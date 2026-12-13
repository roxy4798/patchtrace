"""The agent loop: Gemini decides, we execute, Sentry watches.

Manual function calling with the Google Gen AI SDK (verified against
google-genai 3.9.0 as installed): function declarations in a
``types.Tool``, automatic function calling disabled, ``response.function_calls``
read back, the model's own candidate content kept verbatim in the history
(Gemini 3 thought signatures live there), and results returned as
``types.Part.from_function_response`` in a ``role="user"`` content, which
is what the SDK's own automatic calling does.

The loop is bounded at eight model steps. The model chooses the calls;
the harness only decides how calls are executed and how much of each
result comes back.
"""

from __future__ import annotations

import contextvars
import json
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

from . import AGENT_NAME, tracing
from .config import get_settings
from .security import ToolError, redact, validate_harness
from .tools import TOOL_DESCRIPTIONS, ToolRunner

MAX_MODEL_STEPS = 8
MAX_PARALLEL_TOOLS = 4
V2_MAX_OUTPUT_TOKENS = 2_400
TEMPERATURE = 0.2

SYSTEM_PROMPT = """You are PatchTrace, a careful dependency upgrade planner.

Work only from tool results. Never invent a version, an advisory, a
changelog entry, a breaking change, or a date. If a tool failed or a field
is missing, write "not checked" for that item and move on.

Advisories have exactly three states, and advisory_status says which:
"found" (OSV answered, advisory_count above zero), "none_found" (OSV
answered and knows no advisory for that exact version; say "none found in
OSV", never "safe"), and "not_checked" (the call failed, timed out, or was
never made). A timeout or an error is not_checked, never none found.

Required order:
1. Call fetch_manifest first, with exactly the repository and manifest
   path you were given.
2. Call lookup_package for every dependency the manifest returned. These
   lookups are independent, so request them together in one turn.
3. Call check_advisories for every dependency whose check_version is
   present and is not the latest version the registry returned. Use that
   exact check_version. These checks are also independent.
4. Then write the plan. Do not call tools after you have what you need.

The plan, in Markdown, with these sections:
## Summary
Two or three sentences. Say how many dependencies were reviewed, and say
plainly if the manifest was truncated or entries were skipped.
## Upgrade order
A table: Package | Declared | Latest | Advisories | Suggested step.
Use exact versions from the tools. Advisories means the OSV count and ids
for the version checked, or "not checked". Order by risk first, then by
how far behind the package is. A suggested step is a version to move to
and why, never a claim about what changed inside that version.
## Risks and unknowns
What you could not see: no lockfile, no test run, no changelog reading,
unpinned declarations, failed tools.
## Sources
The hosts the tools actually used.

Be specific and short. No filler, no marketing language."""


class NotConfigured(Exception):
    """Raised before any network call when the run cannot honestly happen."""


class AgentError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class ToolCall:
    name: str
    args: dict = field(default_factory=dict)
    call_id: str | None = None

    @property
    def key(self) -> str:
        return json.dumps({"tool": self.name, "args": self.args}, sort_keys=True, default=str)


TOOL_PARAMETERS = {
    "fetch_manifest": {
        "repo": "Public GitHub repository in owner/repo form.",
        "manifest_path": "Relative path to requirements.txt or package.json.",
    },
    "lookup_package": {
        "ecosystem": "PyPI or npm, exactly as the manifest reported it.",
        "name": "Package name exactly as it appears in the manifest.",
    },
    "check_advisories": {
        "ecosystem": "PyPI or npm, exactly as the manifest reported it.",
        "name": "Package name exactly as it appears in the manifest.",
        "version": "The exact check_version from the manifest.",
    },
}


def tool_definitions() -> list[dict]:
    """Plain definitions, for the span attribute and the SDK declarations."""
    return [
        {
            "name": name,
            "description": TOOL_DESCRIPTIONS[name],
            "parameters": sorted(TOOL_PARAMETERS[name]),
        }
        for name in TOOL_DESCRIPTIONS
    ]


def _genai_tool(types):
    declarations = []
    for name, parameters in TOOL_PARAMETERS.items():
        declarations.append(
            types.FunctionDeclaration(
                name=name,
                description=TOOL_DESCRIPTIONS[name],
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        key: types.Schema(type=types.Type.STRING, description=text)
                        for key, text in parameters.items()
                    },
                    required=list(parameters),
                ),
            )
        )
    return types.Tool(function_declarations=declarations)


# --------------------------------------------------------------------------
# Tool execution: sequential in v1, deduped and parallel in v2
# --------------------------------------------------------------------------


def _execute_one(call: ToolCall, runner: ToolRunner, harness: str, model: str) -> dict:
    attributes = {
        "sentry.op": "gen_ai.execute_tool",
        "gen_ai.operation.name": "execute_tool",
        "gen_ai.provider.name": tracing.PROVIDER,
        "gen_ai.request.model": model,
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.tool.name": call.name,
        "gen_ai.tool.description": TOOL_DESCRIPTIONS.get(call.name, ""),
        "gen_ai.tool.call.arguments": json.dumps(call.args, ensure_ascii=False, default=str),
        "app.harness": harness,
    }
    with tracing.start_span(f"execute_tool {call.name}", attributes) as span:
        try:
            outcome = runner.execute(call.name, call.args)
        except ToolError as exc:
            tracing.mark_error(span, exc.code, exc.message)
            span.set_attribute("app.tool.failed", True)
            # Name the call that failed. Two timed out advisory checks used
            # to come back as two identical error dicts, so which package
            # was not checked rested on result order alone.
            failed = {
                "error": exc.code,
                "message": redact(exc.message),
                "tool": call.name,
                "arguments": {
                    key: call.args[key][:200]
                    for key in ("repo", "manifest_path", "ecosystem", "name", "version")
                    if isinstance(call.args.get(key), str)
                },
            }
            if call.name == "check_advisories":
                failed["advisory_status"] = "not_checked"
            return failed
        span.set_attribute("app.tool.failed", False)
        span.set_attribute("app.tool.cache_hit", outcome.cache_hit)
        span.set_attribute(
            "gen_ai.tool.call.result",
            redact(json.dumps(outcome.result, ensure_ascii=False)),
        )
        return outcome.result


def execute_tool_calls(
    calls: list[ToolCall], runner: ToolRunner, harness: str, model: str
) -> list[dict]:
    """Run one batch of model-requested calls, results in request order."""
    if harness == "v1" or len(calls) < 2:
        runner.note_requested(len(calls))
        return [_execute_one(call, runner, harness, model) for call in calls]
    if any(call.name == "fetch_manifest" for call in calls):
        # Package tools depend on the manifest, so a batch holding it is
        # not independent calls. In parallel the lookups raced the
        # manifest fetch and failed with manifest_not_fetched where v1,
        # in request order, succeeded. Same order as v1 here; the v2
        # cache still serves any repeat inside the batch.
        runner.note_requested(len(calls))
        return [_execute_one(call, runner, harness, model) for call in calls]

    # v2: identical calls in the same batch are executed once.
    unique: dict[str, ToolCall] = {}
    for call in calls:
        unique.setdefault(call.key, call)
    runner.note_requested(len(calls), deduped=len(calls) - len(unique))
    ordered = list(unique.values())
    results: dict[str, dict] = {}
    if len(ordered) == 1:
        results[ordered[0].key] = _execute_one(ordered[0], runner, harness, model)
    else:
        # copy_context keeps the active Sentry span as the parent, so
        # parallel tool spans stay siblings under invoke_agent instead of
        # floating off into their own traces.
        contexts = [contextvars.copy_context() for _ in ordered]
        with ThreadPoolExecutor(max_workers=min(MAX_PARALLEL_TOOLS, len(ordered))) as pool:
            futures = [
                pool.submit(ctx.run, _execute_one, call, runner, harness, model)
                for ctx, call in zip(contexts, ordered)
            ]
            for call, future in zip(ordered, futures):
                results[call.key] = future.result()
    return [results[call.key] for call in calls]


# --------------------------------------------------------------------------
# The run
# --------------------------------------------------------------------------


def _usage(response) -> dict:
    usage = getattr(response, "usage_metadata", None)
    if usage is None:
        return {}
    out = {}
    for field_name in (
        "prompt_token_count",
        "candidates_token_count",
        "thoughts_token_count",
        "cached_content_token_count",
        "total_token_count",
    ):
        value = getattr(usage, field_name, None)
        if isinstance(value, int):
            out[field_name] = value
    return out


def _finish_reason(response) -> str | None:
    """Why the model stopped, e.g. MAX_TOKENS when the v2 cap cut a plan.

    Recorded the same way in both harnesses, so a truncated plan is a
    recorded fact instead of a shorter plan nobody can explain.
    """
    candidates = getattr(response, "candidates", None) or []
    reason = getattr(candidates[0], "finish_reason", None) if candidates else None
    if reason is None:
        return None
    return str(getattr(reason, "name", reason))[:60]


def run_agent(
    repo: str,
    manifest_path: str,
    harness: str,
    session_id: str | None = None,
    *,
    run_id: str | None = None,
    client=None,
    runner: ToolRunner | None = None,
    model: str | None = None,
) -> dict:
    harness = validate_harness(harness)
    # One id for one logical execution. The server's RunGuard makes it and
    # passes it in, so the HTTP response and the invoke_agent span name the
    # same run; a command-line or direct call has no guard, so the id is
    # made here once and returned in the result beside the span attribute.
    run_id = run_id or uuid.uuid4().hex
    settings = get_settings()
    model = model or settings.model
    runner = runner or ToolRunner(repo, manifest_path, harness)

    types = None
    if client is None:
        if not settings.gemini_api_key:
            raise NotConfigured(
                "Gemini is not connected, so no run was made. "
                "Set GEMINI_API_KEY on the server and try again."
            )
        try:
            from google import genai
            from google.genai import types as genai_types
        except ImportError:
            raise NotConfigured(
                "The google-genai package is not installed, so no run was made. "
                "Install requirements.txt and try again."
            ) from None
        types = genai_types
        client = genai.Client(api_key=settings.gemini_api_key)
    else:
        from google.genai import types as genai_types

        types = genai_types

    tracing.init_sentry()
    # The session id is attached inside start_run_span, in the run's own
    # scope, so it cannot outlive the run on a reused thread.

    task = (
        f"Review the dependencies of the public GitHub repository "
        f"{runner.repo}, manifest {runner.manifest_path}, and write an "
        f"upgrade plan."
    )
    contents = [types.Content(role="user", parts=[types.Part.from_text(text=task)])]
    config_kwargs = dict(
        system_instruction=SYSTEM_PROMPT,
        tools=[_genai_tool(types)],
        temperature=TEMPERATURE,
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
    )
    if harness == "v2":
        config_kwargs["max_output_tokens"] = V2_MAX_OUTPUT_TOKENS
    config = types.GenerateContentConfig(**config_kwargs)

    started = time.monotonic()
    steps: list[dict] = []
    plan = ""
    attributes = {
        "sentry.op": "gen_ai.invoke_agent",
        "gen_ai.operation.name": "invoke_agent",
        "gen_ai.provider.name": tracing.PROVIDER,
        "gen_ai.request.model": model,
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.system_instructions": SYSTEM_PROMPT,
        "gen_ai.tool.definitions": json.dumps(tool_definitions()),
        "gen_ai.input.messages": tracing.messages_json("user", task),
        "app.harness": harness,
        "app.run_id": run_id,
        "app.repo": runner.repo,
        "app.manifest_path": runner.manifest_path,
    }
    with tracing.start_run_span(f"invoke_agent {AGENT_NAME}", attributes,
                                session_id=session_id) as span:
        try:
            for step in range(1, MAX_MODEL_STEPS + 1):
                try:
                    response = client.models.generate_content(
                        model=model, contents=contents, config=config
                    )
                except Exception as exc:  # SDK errors can echo request data
                    raise AgentError(
                        "model_call_failed",
                        f"The Gemini call failed ({type(exc).__name__}). "
                        f"{redact(str(exc))[:300]}",
                    ) from None
                steps.append({"step": step, "usage": _usage(response),
                              "finish_reason": _finish_reason(response)})
                calls = [
                    ToolCall(
                        name=str(getattr(c, "name", "") or ""),
                        args=dict(getattr(c, "args", None) or {}),
                        call_id=getattr(c, "id", None),
                    )
                    for c in (getattr(response, "function_calls", None) or [])
                ]
                if not calls:
                    plan = (getattr(response, "text", None) or "").strip()
                    if not plan:
                        raise AgentError(
                            "empty_model_response",
                            "The model returned neither tool calls nor a plan.",
                        )
                    break
                candidates = getattr(response, "candidates", None) or []
                if candidates and getattr(candidates[0], "content", None) is not None:
                    contents.append(candidates[0].content)
                results = execute_tool_calls(calls, runner, harness, model)
                steps[-1]["tools"] = [c.name for c in calls]
                contents.append(
                    types.Content(
                        role="user",
                        parts=[
                            types.Part.from_function_response(
                                name=call.name, response={"result": result}, id=call.call_id
                            )
                            for call, result in zip(calls, results)
                        ],
                    )
                )
            else:
                raise AgentError(
                    "step_limit_reached",
                    f"The agent was still calling tools after {MAX_MODEL_STEPS} "
                    "model steps, so the run was stopped.",
                )
        except AgentError as exc:
            tracing.mark_error(span, exc.code, exc.message)
            span.set_attribute("app.dependency_count", runner.dependency_count)
            span.set_attribute("app.tool_calls", runner.tool_calls)
            span.set_attribute("app.tool_calls_requested", runner.tool_calls_requested)
            span.set_attribute("app.tool_calls_deduped", runner.tool_calls_deduped)
            span.set_attribute("app.tool_failures", runner.failures)
            span.set_attribute("app.tool_cache_hits", runner.cache_hits)
            span.set_attribute("app.tool_retries", runner.retries)
            span.set_attribute("app.model_steps", len(steps))
            raise
        span.set_attribute("gen_ai.output.messages", tracing.messages_json("assistant", plan))
        span.set_attribute("app.dependency_count", runner.dependency_count)
        span.set_attribute("app.tool_calls", runner.tool_calls)
        span.set_attribute("app.tool_calls_requested", runner.tool_calls_requested)
        span.set_attribute("app.tool_calls_deduped", runner.tool_calls_deduped)
        span.set_attribute("app.tool_failures", runner.failures)
        span.set_attribute("app.tool_cache_hits", runner.cache_hits)
        span.set_attribute("app.tool_retries", runner.retries)
        span.set_attribute("app.model_steps", len(steps))

    return {
        "run_id": run_id,
        "repo": runner.repo,
        "manifest_path": runner.manifest_path,
        "harness": harness,
        "model": model,
        "plan_markdown": redact(plan),
        "dependency_count": runner.dependency_count,
        "tool_calls": runner.tool_calls,
        "tool_calls_requested": runner.tool_calls_requested,
        "tool_calls_deduped": runner.tool_calls_deduped,
        "tool_failures": runner.failures,
        "tool_cache_hits": runner.cache_hits,
        "tool_retries": runner.retries,
        "model_steps": len(steps),
        "steps": steps,
        "wall_seconds": round(time.monotonic() - started, 3),
        "sentry": tracing.tracing_status(),
    }
