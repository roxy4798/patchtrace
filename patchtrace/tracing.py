"""Sentry Agent Tracing, and an honest no-op when Sentry is not connected.

Two layers, both from Sentry's own Python documentation:

1. The official Google Gen AI integration
   (https://docs.sentry.io/platforms/python/agent-tracing/google-genai/)
   instruments ``models.generate_content``, so every model call lands in
   the trace with its prompt, tool definitions, tool calls, model and
   token usage. We pass function *declarations*, not Python functions, so
   the integration does not also wrap our tools.

2. Manual spans for the parts only we know about
   (https://docs.sentry.io/platforms/python/agent-tracing/manual-instrumentation/):
   one ``invoke_agent PatchTrace`` span for the whole run and one
   ``execute_tool {name}`` child per tool execution. Model spans end
   before tools start, so model and tool spans are siblings and model
   latency never hides tool latency.

Verified against sentry-sdk 3.1.0 as installed: ``start_span(name=...,
attributes={...})``, ``span.set_attribute``, ``span.status = "error"``,
``isolation_scope()``, ``new_trace()``, and the integration's provider
name ``gcp.gemini``. In 3.1.0
``set_conversation_id`` lives at ``sentry_sdk.ai.set_conversation_id``
rather than on the top-level module, so it is looked up with ``getattr``
and skipped if a future SDK moves it again.
"""

from __future__ import annotations

import contextlib
import json

from .config import get_settings
from .security import redact

PROVIDER = "gcp.gemini"  # what GoogleGenAIIntegration writes on model spans

_state = {"initialised": False, "integration": False}


def _sentry():
    try:
        import sentry_sdk
    except ImportError:
        return None
    return sentry_sdk


def init_sentry() -> bool:
    """Initialise once, only if a DSN is configured and the SDK is present."""
    if _state["initialised"]:
        return True
    settings = get_settings()
    sentry_sdk = _sentry()
    if not settings.sentry_dsn or sentry_sdk is None:
        return False
    integrations = []
    try:
        from sentry_sdk.integrations.google_genai import GoogleGenAIIntegration

        integrations.append(GoogleGenAIIntegration())
        _state["integration"] = True
    except Exception:
        # Manual agent/tool spans are still worth sending; the status
        # endpoint says plainly that the model integration is missing.
        _state["integration"] = False
    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        traces_sample_rate=1.0,
        data_collection={"gen_ai": {"inputs": True, "outputs": True}},
        integrations=integrations,
    )
    _state["initialised"] = True
    return True


def tracing_status() -> dict:
    return {
        "initialised": bool(_state["initialised"]),
        "google_genai_integration": bool(_state["integration"]),
    }


def set_conversation(session_id: str | None) -> bool:
    """Attach the browser's real session id, if there is one.

    Sentry's docs are explicit: reuse the application's existing session
    id, and omit it rather than deriving one from a trace or request id.
    The command-line script therefore passes None.
    """
    if not session_id or not _state["initialised"]:
        return False
    sentry_sdk = _sentry()
    if sentry_sdk is None:
        return False
    setter = getattr(sentry_sdk, "set_conversation_id", None)
    if setter is None:
        ai = getattr(sentry_sdk, "ai", None)
        if ai is None:
            try:
                from sentry_sdk import ai as ai_module

                ai = ai_module
            except ImportError:
                return False
        setter = getattr(ai, "set_conversation_id", None)
    if setter is None:
        return False
    setter(session_id)
    return True


class _NoopSpan:
    """Same shape as a Sentry span, for runs with no DSN configured."""

    def __init__(self):
        self.status = "ok"
        self.attributes: dict = {}

    def set_attribute(self, key, value):
        self.attributes[key] = value

    def set_attributes(self, attributes):
        self.attributes.update(attributes)


@contextlib.contextmanager
def start_span(name: str, attributes: dict):
    """A real Sentry span when connected, a quiet no-op when not."""
    sentry_sdk = _sentry() if _state["initialised"] else None
    if sentry_sdk is None:
        yield _NoopSpan()
        return
    with sentry_sdk.start_span(name=name, attributes=attributes) as span:
        yield span


@contextlib.contextmanager
def forked_scope():
    """A Sentry scope of this thread's own, forked from the current one.

    ``contextvars.copy_context()`` copies the ContextVar bindings, not
    the objects they point at, so worker threads handed a copied context
    still share one Scope object. A span stores the active span on that
    object (``scope.span = self`` when it starts, the previous span when
    it ends), so parallel workers overwrite each other's active span and
    the next span a worker starts is parented to a sibling tool, or to a
    sibling's HTTP span, instead of the run root. That is what the
    production trace of 15 December 2026 showed.

    ``new_scope()`` forks the current scope: the copy keeps the root span
    as its active span, but starting and ending spans in it touches only
    the copy. It must be entered inside the worker thread, after the
    copied context is running, so each worker forks for itself.
    """
    sentry_sdk = _sentry() if _state["initialised"] else None
    if sentry_sdk is None:
        yield
        return
    with sentry_sdk.new_scope():
        yield


@contextlib.contextmanager
def start_run_span(name: str, attributes: dict, session_id: str | None = None):
    """The root span of one run, in a trace of its own.

    A root span takes its trace id from the scope's propagation context,
    and nothing in the SDK resets that context when a span ends. Web
    framework integrations reset it per request; this standard-library
    server has no such integration, and the SDK's default threading
    integration forks the main thread's scopes -- propagation context
    object included -- into every request thread. Without an explicit
    boundary every run in the process therefore shares one trace id,
    which is what the first two real runs did.

    So each run gets a forked isolation scope, so run data such as the
    conversation id cannot leak back into the thread that served it, and
    ``new_trace()`` inside it, because forking alone keeps the same
    propagation context. There is no Sentry in the browser and no
    incoming trace to continue, so a fresh trace per run is the honest
    boundary; the conversation id still groups runs from one tab.
    """
    sentry_sdk = _sentry() if _state["initialised"] else None
    if sentry_sdk is None:
        yield _NoopSpan()
        return
    with sentry_sdk.isolation_scope():
        sentry_sdk.new_trace()
        set_conversation(session_id)
        with sentry_sdk.start_span(name=name, attributes=attributes) as span:
            yield span


def mark_error(span, code: str, message: str) -> None:
    span.status = "error"
    span.set_attribute("error.type", code)
    span.set_attribute("sentry.status.message", redact(message)[:500])


def messages_json(role: str, text: str) -> str:
    """Sentry's {role, parts} message shape, as a JSON string.

    Span attributes only accept primitives, so complex values are always
    JSON strings.
    """
    return json.dumps(
        [{"role": role, "parts": [{"type": "text", "content": redact(text)}]}],
        ensure_ascii=False,
    )


def flush(timeout: float = 5.0) -> None:
    sentry_sdk = _sentry() if _state["initialised"] else None
    if sentry_sdk is not None:
        sentry_sdk.flush(timeout=timeout)
