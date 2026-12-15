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
from .plan_check import check_plan
from .config import get_settings
from .security import ToolError, normalize_name, redact, validate_harness
from .tools import TOOL_DESCRIPTIONS, ToolRunner

MAX_MODEL_STEPS = 8
MAX_PARALLEL_TOOLS = 4
# Bounded execution, added 2026-12-14 after the locked pair and the demo,
# so no historical number was measured under these limits. The Google Gen
# AI SDK sets no request timeout of its own (checked in the installed
# 3.9.0: an unset HttpOptions.timeout reaches httpx as None), so one hung
# model call used to hold the server's only run slot until a restart.
# Observed real model calls were under two seconds; sixty is generous.
MODEL_TIMEOUT_SECONDS = 60.0
# One cooperative deadline for the whole run, checked before every model
# call and tool batch, with each call's own timeout shrunk to what is
# left. Railway can close a request after five minutes without data, and
# a cold start already ate about 32 seconds before one real run began, so
# the run itself stops at four minutes and answers with a named error
# instead of being cut off silently. A legitimately slow run can hit
# this; that is the stated trade.
RUN_DEADLINE_SECONDS = 240.0
# Eight dependencies need at most 17 calls in the required order. The
# model may retry a failure, but it may not ask for unbounded work in one
# batch or across a run, which the step limit alone never prevented.
MAX_TOOL_CALLS_REQUESTED = 40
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
        call_started = time.monotonic()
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
            return failed, {"status": "error", "error_code": exc.code,
                            "cache_hit": False,
                            "duration_seconds": time.monotonic() - call_started}
        span.set_attribute("app.tool.failed", False)
        span.set_attribute("app.tool.cache_hit", outcome.cache_hit)
        span.set_attribute(
            "gen_ai.tool.call.result",
            redact(json.dumps(outcome.result, ensure_ascii=False)),
        )
        return outcome.result, {"status": "ok", "error_code": None,
                                "cache_hit": bool(outcome.cache_hit),
                                "duration_seconds": time.monotonic() - call_started}


# What one executed call may say in the HTTP response. An allowlist, so a
# v1 registry payload (descriptions, readmes) never rides back to the page
# just because the graph needs a version number.
_RESULT_FIELDS = ("source", "ecosystem", "name", "latest_version",
                  "version_checked", "advisory_status", "advisory_count",
                  "advisories_shown", "total_found", "truncated",
                  "result_truncated")
_ARGUMENT_FIELDS = ("repo", "manifest_path", "ecosystem", "name", "version")


def _call_record(call: ToolCall, step: int | None, result: dict, meta: dict) -> dict:
    """One executed tool call as response evidence, from the call itself.

    The duration was measured in this process around the execution. It is
    a length, never a position: no start offset is recorded or implied,
    and parallel calls keep request order here, not finish order.
    """
    summary = {}
    if meta["status"] == "ok" and isinstance(result, dict):
        for key in _RESULT_FIELDS:
            value = result.get(key)
            if isinstance(value, str):
                summary[key] = redact(value)[:300]
            elif isinstance(value, (int, bool)) or value is None and key in result:
                summary[key] = value
        if isinstance(result.get("dependencies"), list):
            summary["dependency_count"] = len(result["dependencies"])
    subject = call.args.get("name")
    return {
        "tool": redact(call.name)[:60],
        "requested_at_step": step,
        "subject": redact(subject)[:214]
                   if call.name in ("lookup_package", "check_advisories")
                   and isinstance(subject, str) else None,
        "arguments": {key: redact(call.args[key])[:200]
                      for key in _ARGUMENT_FIELDS
                      if isinstance(call.args.get(key), str)},
        "status": meta["status"],
        "error_code": meta["error_code"],
        "cache_hit": meta["cache_hit"],
        "duration_seconds": round(meta["duration_seconds"], 6),
        "result": summary,
    }


def execute_tool_calls(
    calls: list[ToolCall], runner: ToolRunner, harness: str, model: str,
    *, step: int | None = None, records: list[dict] | None = None,
) -> list[dict]:
    """Run one batch of model-requested calls, results in request order.

    ``records``, when given, collects one evidence record per call that
    reached execution (cache hits included, v2 batch duplicates not, which
    matches the ``tool_calls`` counter), in request order.
    """
    if harness == "v1" or len(calls) < 2 or any(
            call.name == "fetch_manifest" for call in calls):
        # A batch holding the manifest is not independent calls: in
        # parallel the lookups raced the manifest fetch and failed with
        # manifest_not_fetched where v1, in request order, succeeded.
        # Same order as v1 here; the v2 cache still serves any repeat.
        runner.note_requested(len(calls))
        executed = list(calls)
        outcomes = [_execute_one(call, runner, harness, model) for call in executed]
        results = [result for result, _ in outcomes]
    else:
        # v2: identical calls in the same batch are executed once.
        unique: dict[str, ToolCall] = {}
        for call in calls:
            unique.setdefault(call.key, call)
        runner.note_requested(len(calls), deduped=len(calls) - len(unique))
        executed = list(unique.values())
        if len(executed) == 1:
            outcomes = [_execute_one(executed[0], runner, harness, model)]
        else:
            # copy_context carries the run's Sentry context into the
            # worker, but only the bindings: every worker would still
            # share one Scope object, and a span stores the active span
            # on that object, so parallel tools parented each other in
            # the production trace. Each worker therefore forks the
            # scope for itself before executing; the fork keeps the root
            # span active, so tools stay siblings under invoke_agent and
            # their HTTP spans stay under their own tool.
            def execute_isolated(call):
                with tracing.forked_scope():
                    return _execute_one(call, runner, harness, model)

            contexts = [contextvars.copy_context() for _ in executed]
            with ThreadPoolExecutor(
                    max_workers=min(MAX_PARALLEL_TOOLS, len(executed))) as pool:
                futures = [
                    pool.submit(ctx.run, execute_isolated, call)
                    for ctx, call in zip(contexts, executed)
                ]
                outcomes = [future.result() for future in futures]
        by_key = {call.key: result for call, (result, _) in zip(executed, outcomes)}
        results = [by_key[call.key] for call in calls]
    if records is not None:
        records.extend(_call_record(call, step, result, meta)
                       for call, (result, meta) in zip(executed, outcomes))
    return results


def _text(value, limit: int):
    """Upstream/manifest text for the response: redacted and bounded.

    A public manifest or registry can carry a secret-shaped string or a
    name thousands of characters long (package.json names are not
    validated by the parser); neither may ride into the HTTP response
    whole, exactly as _call_record already treats call fields.
    """
    return redact(value)[:limit] if isinstance(value, str) else None


def _execution(runner, records: list[dict]) -> dict:
    """Structured evidence of this run, assembled from tool facts only.

    Dependencies come from the manifest the tool parsed, latest versions
    from the registry answers, advisories from the OSV answers. A lookup
    or check that failed or was never made stays null / not_checked; the
    model plan is never a source here, and no relationship between
    packages, severity or risk score exists to report.
    """
    manifest = getattr(runner, "manifest", None) or {}
    facts = runner.facts
    ecosystem = manifest.get("ecosystem")
    lookups = {normalize_name(ecosystem or "PyPI", k): v
               for k, v in (facts.get("lookups") or {}).items()}
    advisories = {normalize_name(ecosystem or "PyPI", k): v
                  for k, v in (facts.get("advisories") or {}).items()}
    dependencies = []
    for dep in manifest.get("dependencies") or []:
        key = normalize_name(ecosystem or "PyPI", dep["name"])
        lookup = lookups.get(key) or {}
        advisory = advisories.get(key)
        dependencies.append({
            "name": _text(dep["name"], 214), "declared": _text(dep["declared"], 200),
            "check_version": _text(dep.get("check_version"), 64),
            "pinned": dep.get("pinned"), "group": _text(dep.get("group"), 40),
            "latest_version": _text(lookup.get("latest_version"), 64),
            "lookup_source": _text(lookup.get("source"), 60),
            # not_checked covers both "the call failed" and "no call was
            # made"; the tool call records say which, this field never
            # upgrades either into a result.
            "advisory_status": advisory["status"] if advisory else "not_checked",
            "advisory_count": advisory.get("count") if advisory else None,
            "advisories_shown": advisory.get("shown") if advisory else None,
            "version_checked": _text(advisory.get("version_checked"), 64) if advisory else None,
            "advisories": [
                {"id": _text(a.get("id"), 80), "summary": _text(a.get("summary"), 300),
                 "fixed_in": [_text(v, 64) for v in (a.get("fixed_in") or [])[:5]
                              if isinstance(v, str)]}
                for a in (advisory.get("advisories") or [])[:10]
                if isinstance(a, dict)] if advisory else [],
        })
    return {
        "ecosystem": ecosystem,
        "manifest": {"total_found": manifest.get("total_found"),
                     "truncated": manifest.get("truncated"),
                     "skipped": [_text(x, 200) for x in (manifest.get("skipped") or [])[:8]
                                 if isinstance(x, str)]} if manifest else None,
        "dependencies": dependencies,
        "tool_calls": records,
        "sources": [_text(x, 60) for x in (facts.get("sources") or [])
                    if isinstance(x, str)],
        "note": ("Tool and model durations were measured in this process "
                 "around each call. They are lengths, not positions: no "
                 "start offset is recorded, and parallel calls are listed "
                 "in request order, not finish order."),
    }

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
        # Part of the SDK's own total, so the page never has to print an
        # equation that does not add up.
        "tool_use_prompt_token_count",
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
    deadline_seconds: float = RUN_DEADLINE_SECONDS,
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
    deadline = started + deadline_seconds
    runner.deadline = deadline
    steps: list[dict] = []
    call_records: list[dict] = []
    trace_id = None
    plan_checked: dict = {}

    def remaining() -> float:
        left = deadline - time.monotonic()
        if left <= 0:
            raise AgentError(
                "run_deadline",
                f"The run reached its {deadline_seconds:g} second time limit, "
                "so it was stopped instead of holding the only run slot. "
                "Model quota may already have been spent.",
            )
        return left

    def stamp(span) -> None:
        span.set_attribute("app.dependency_count", runner.dependency_count)
        span.set_attribute("app.tool_calls", runner.tool_calls)
        span.set_attribute("app.tool_calls_requested", runner.tool_calls_requested)
        span.set_attribute("app.tool_calls_deduped", runner.tool_calls_deduped)
        span.set_attribute("app.tool_failures", runner.failures)
        span.set_attribute("app.tool_cache_hits", runner.cache_hits)
        span.set_attribute("app.tool_retries", runner.retries)
        span.set_attribute("app.model_steps", len(steps))
        if runner.provenance:
            span.set_attribute("app.manifest_pinned", runner.provenance["pinned"])
            span.set_attribute("app.manifest_sha256", runner.provenance["manifest_sha256"])
            if runner.provenance["commit_sha"]:
                span.set_attribute("app.manifest_commit_sha",
                                   runner.provenance["commit_sha"])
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
        # The trace this run is actually in, so the HTTP response can name
        # it instead of a person matching timestamps in a dashboard.
        # None when Sentry is not connected; never invented.
        trace_id = getattr(span, "trace_id", None)
        try:
            for step in range(1, MAX_MODEL_STEPS + 1):
                config.http_options = types.HttpOptions(
                    timeout=max(1, int(min(MODEL_TIMEOUT_SECONDS, remaining()) * 1000)))
                model_started = time.monotonic()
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
                              "finish_reason": _finish_reason(response),
                              # Measured here, around the SDK call. The
                              # Sentry span is the tracing record; this is
                              # the same call's length for the response,
                              # with no start position attached.
                              "duration_seconds": round(
                                  time.monotonic() - model_started, 6)})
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
                remaining()
                if runner.tool_calls_requested + len(calls) > MAX_TOOL_CALLS_REQUESTED:
                    runner.note_requested(len(calls))
                    raise AgentError(
                        "tool_call_limit_reached",
                        f"The model asked for more than {MAX_TOOL_CALLS_REQUESTED} "
                        "tool calls in one run, so the run was stopped before "
                        "that batch ran.",
                    )
                candidates = getattr(response, "candidates", None) or []
                if candidates and getattr(candidates[0], "content", None) is not None:
                    contents.append(candidates[0].content)
                results = execute_tool_calls(calls, runner, harness, model,
                                             step=step, records=call_records)
                steps[-1]["tools"] = [redact(c.name)[:60] for c in calls]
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
            stamp(span)
            raise
        plan_checked = check_plan(plan, runner.facts)
        span.set_attribute("gen_ai.output.messages", tracing.messages_json("assistant", plan))
        span.set_attribute("app.plan_warnings", plan_checked["warning_count"])
        stamp(span)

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
        "manifest_provenance": runner.provenance,
        "plan_check": plan_checked,
        "execution": _execution(runner, call_records),
        "sentry_trace_id": trace_id,
        "sentry": tracing.tracing_status(),
    }
