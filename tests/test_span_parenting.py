"""Parallel tool spans are siblings under the run root, with the real SDK.

The production trace of 15 December 2026 showed lookup_package and
check_advisories spans nested under other tools and under HTTP client
spans. ``contextvars.copy_context()`` copies the ContextVar bindings,
not the objects they point at, so every worker shared one Sentry Scope
object, and a span stores the active span on that object
(``scope.span = self`` in ``Span._start``). Whichever worker started a
span last became the parent of the next span another worker started.

The earlier trace-boundary tests missed this because their stub tools
returned instantly, so the spans barely overlapped. Here a barrier
inside each tool's child span holds every span of a batch open at once,
which makes the old failure deterministic rather than a timing lottery.

The SDK is real with its default integrations; the transport keeps
envelopes in memory and the DSN points at example.invalid. The child
span stands in for the HTTP client span the stdlib integration starts
inside a tool: both take their parent from the current scope. No model
or network call happens.

The expanded scenarios below keep that original test and add the
production shape (1 fetch, 8 lookups in one batch, 3 advisory checks;
the real pool caps a batch at four workers, so the lookups overlap in
two barrier-held waves of four), sequential v1 execution, two
concurrent ``run_agent`` calls whose eight lookup workers meet at one
barrier, handled and unhandled tool exceptions, context propagation
into the workers, run id correlation, and the old shared-trace
regression. The model client is scripted; ``run_agent``, its spans and
``execute_tool_calls`` are the real code. Local only: none of this says
anything about a deployed run.

    python -m unittest tests.test_span_parenting -v
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from patchtrace.config import sdk_available  # noqa: E402

LOOKUPS = ["Flask", "Flask-Cors", "Werkzeug", "gunicorn"]
CHECKS = ["Flask", "Werkzeug", "click"]


def _scenario() -> dict:
    import threading
    from types import SimpleNamespace

    for key in ("GEMINI_API_KEY", "SENTRY_DSN", "SENTRY_TRACE", "SENTRY_BAGGAGE"):
        os.environ.pop(key, None)

    import sentry_sdk
    from sentry_sdk.transport import Transport

    envelopes = []
    lock = threading.Lock()

    class MemoryTransport(Transport):
        def capture_envelope(self, envelope):
            with lock:
                envelopes.append(envelope)

    sentry_sdk.init(
        dsn="https://0123456789abcdef0123456789abcdef@o0.example.invalid/1",
        traces_sample_rate=1.0,
        transport=MemoryTransport(),
    )

    from patchtrace import tracing
    from patchtrace.agent import ToolCall, execute_tool_calls

    tracing._state["initialised"] = True

    class BarrierRunner:
        """Holds every tool of a batch open at once, inside a child span."""

        def __init__(self, parties):
            self.barrier = threading.Barrier(parties)

        def note_requested(self, requested, deduped=0):
            pass

        def execute(self, name, args):
            with tracing.start_span(f"http.client {args['name']}",
                                    {"sentry.op": "http.client"}):
                self.barrier.wait(timeout=10)
            return SimpleNamespace(result={"ok": True}, cache_hit=False)

    with tracing.start_run_span("invoke_agent PatchTrace",
                                {"sentry.op": "gen_ai.invoke_agent"}):
        execute_tool_calls(
            [ToolCall("lookup_package", {"ecosystem": "PyPI", "name": n})
             for n in LOOKUPS],
            BarrierRunner(len(LOOKUPS)), "v2", "test-model")
        execute_tool_calls(
            [ToolCall("check_advisories",
                      {"ecosystem": "PyPI", "name": n, "version": "1.0"})
             for n in CHECKS],
            BarrierRunner(len(CHECKS)), "v2", "test-model")

    sentry_sdk.flush(timeout=10.0)

    def attribute(span, key):
        value = (span.get("attributes") or {}).get(key)
        return value.get("value") if isinstance(value, dict) else value

    spans = []
    for envelope in envelopes:
        for item in envelope.items:
            payload = item.payload.json if item.payload else None
            if isinstance(payload, dict):
                for span in payload.get("items") or []:
                    spans.append({
                        "name": span.get("name"),
                        "trace_id": span.get("trace_id"),
                        "span_id": span.get("span_id"),
                        "parent_span_id": span.get("parent_span_id"),
                        "is_segment": span.get("is_segment"),
                        "arguments": attribute(span, "gen_ai.tool.call.arguments"),
                    })
    return {"spans": spans, "sdk_version": sentry_sdk.VERSION}


TWELVE_LOOKUPS = ["Flask", "Flask-Cors", "Werkzeug", "gunicorn",
                  "Flask-RESTful", "python-decouple", "itsdangerous", "click"]
TWELVE_CHECKS = ["Flask", "Werkzeug", "click"]


# --------------------------------------------------------------------------
# Expanded scenarios: only run in the subprocess, never on import
# --------------------------------------------------------------------------


def _expanded(mode: str) -> dict:
    import contextvars
    import threading
    from types import SimpleNamespace

    for key in ("GEMINI_API_KEY", "SENTRY_DSN", "SENTRY_TRACE", "SENTRY_BAGGAGE"):
        os.environ.pop(key, None)

    import sentry_sdk
    from sentry_sdk.transport import Transport

    envelopes = []
    lock = threading.Lock()

    class MemoryTransport(Transport):
        def capture_envelope(self, envelope):
            with lock:
                envelopes.append(envelope)

    # Default integrations stay on, exactly as tracing.init_sentry leaves
    # them; the transport is memory and the DSN is example.invalid.
    sentry_sdk.init(
        dsn="https://0123456789abcdef0123456789abcdef@o0.example.invalid/1",
        traces_sample_rate=1.0,
        transport=MemoryTransport(),
    )

    from google.genai import types

    from patchtrace import tracing
    from patchtrace.agent import ToolCall, execute_tool_calls, run_agent
    from patchtrace.security import ToolError

    tracing._state["initialised"] = True
    # Set on the run thread only. A worker seeing it proves the copied
    # context really reached that worker; a different run's worker
    # seeing its own value proves the contexts did not cross.
    marker = contextvars.ContextVar("patchtrace_test_marker", default=None)

    class Runner:
        """Stub tools with a child span, optional barriers and failures."""

        def __init__(self, label, barriers=None, failures=None):
            self.label = label
            self.barriers = barriers or {}
            self.failure_plan = failures or {}
            self.repo = "example/project"
            self.manifest_path = "requirements.txt"
            self.dependency_count = 8
            self.tool_calls = 0
            self.tool_calls_requested = 0
            self.tool_calls_deduped = 0
            self.failures = 0
            self.cache_hits = 0
            self.retries = 0
            self.deadline = None
            self.provenance = None
            self.facts = {"dependencies": [], "lookups": {}, "advisories": {},
                          "sources": [], "failures": []}
            self.observations = []
            self.order = []
            self._active = {}
            self._active_total = 0
            self.max_active = {}
            self.max_global = 0
            self._lock = threading.Lock()


        def note_requested(self, requested, deduped=0):
            with self._lock:
                self.tool_calls_requested += requested
                self.tool_calls_deduped += deduped

        def execute(self, name, args):
            subject = args.get("name") or "manifest"
            with self._lock:
                self.tool_calls += 1
                self.order.append([name, subject])
                self._active[name] = self._active.get(name, 0) + 1
                self._active_total += 1
                self.max_active[name] = max(self.max_active.get(name, 0),
                                            self._active[name])
                self.max_global = max(self.max_global, self._active_total)
                active = sentry_sdk.get_current_scope().span
                self.observations.append({
                    "tool": name, "subject": subject, "marker": marker.get(),
                    "thread": threading.get_ident(),
                    "trace_id": getattr(active, "trace_id", None),
                    "tool_span_id": getattr(active, "span_id", None),
                })
            try:
                # Stands in for the HTTP client span the stdlib
                # integration starts inside a real tool: it takes its
                # parent from the current scope, and the test attributes
                # say which tool it belongs to.
                with tracing.start_span("http.client", {
                        "sentry.op": "http.client", "app.test.tool": name,
                        "app.test.subject": subject, "app.test.run": self.label}):
                    barrier = self.barriers.get(name)
                    if barrier is not None:
                        barrier.wait(timeout=10)
                    failure = self.failure_plan.get((name, subject))
                    if failure == "tool_error":
                        with self._lock:
                            self.failures += 1
                        raise ToolError("upstream_timeout", "stub timeout")
                    if failure == "unexpected":
                        raise RuntimeError("stub unexpected tool failure")
                return SimpleNamespace(
                    result={"ok": True, "tool": name, "name": subject},
                    cache_hit=False)
            finally:
                with self._lock:
                    self._active[name] -= 1
                    self._active_total -= 1

        def record(self):
            return {"label": self.label, "observations": self.observations,
                    "order": self.order, "max_active": self.max_active,
                    "max_global": self.max_global}


    def fetch():
        return ("fetch_manifest", {"repo": "example/project",
                                   "manifest_path": "requirements.txt"})

    def lookup(name):
        return ("lookup_package", {"ecosystem": "PyPI", "name": name})

    def check(name):
        return ("check_advisories",
                {"ecosystem": "PyPI", "name": name, "version": "1.0"})

    def make_client(batches):
        def response(calls=None, text=None):
            parts = [types.Part.from_text(text=text)] if text else [
                types.Part.from_function_call(name=c.name, args=c.args)
                for c in calls]
            return SimpleNamespace(
                function_calls=calls,
                candidates=[SimpleNamespace(
                    content=types.Content(role="model", parts=parts),
                    finish_reason=types.FinishReason.STOP)],
                text=text,
                usage_metadata=SimpleNamespace(prompt_token_count=10,
                                               candidates_token_count=5,
                                               total_token_count=15))

        script = [response([SimpleNamespace(name=name, args=args,
                                            id=f"c{i}-{j}")
                            for j, (name, args) in enumerate(batch)])
                  for i, batch in enumerate(batches)]
        script.append(response(text="## Summary\nStub plan."))

        class Models:
            def generate_content(self, *, model, contents, config):
                return script.pop(0)

        return SimpleNamespace(models=Models())

    results = []
    errors = []
    extra = {}

    def one_run(label, harness, batches, runner, run_id=None, session_id=None):
        result = run_agent("example/project", "requirements.txt", harness,
                           session_id=session_id, run_id=run_id,
                           client=make_client(batches), runner=runner,
                           model="test-model")
        with lock:
            results.append({"label": label, "run_id": result["run_id"],
                            "sentry_trace_id": result["sentry_trace_id"],
                            "harness": result["harness"],
                            "runner": runner.record()})
        return result

    if mode == "twelve":
        # The production shape. MAX_PARALLEL_TOOLS is 4, so the 8 lookups
        # run as two waves; a reusable barrier of 4 holds each wave's
        # tool and HTTP spans open together. The 3 checks meet at 3.
        marker.set("twelve-marker")
        runner = Runner("fixture-twelve-run", barriers={
            "lookup_package": threading.Barrier(4),
            "check_advisories": threading.Barrier(3)})
        one_run("twelve", "v2",
                [[fetch()], [lookup(n) for n in TWELVE_LOOKUPS],
                 [check(n) for n in TWELVE_CHECKS]],
                runner, run_id="fixture-twelve-run", session_id="tab-twelve")
    elif mode == "sequential":
        marker.set("sequential-marker")
        one_run("sequential", "v1",
                [[fetch()], [lookup(n) for n in ("Flask", "Werkzeug", "click")],
                 [check(n) for n in ("Flask", "click")]],
                Runner("sequential"))
    elif mode == "concurrent":
        # Function level only: production has one run slot (proved in
        # test_trace_boundary). One barrier of 8 across both runs, so all
        # eight lookup tool spans and their HTTP spans are provably open
        # at the same time, four per run.
        shared = threading.Barrier(8)

        def run_in_thread(label):
            try:
                marker.set(f"{label}-marker")
                runner = Runner(label, barriers={"lookup_package": shared})
                one_run(label, "v2",
                        [[fetch()],
                         [lookup(n) for n in ("Flask", "Werkzeug",
                                              "click", "gunicorn")]],
                        runner, run_id=label)
            except Exception as exc:  # reported, never swallowed
                with lock:
                    errors.append(f"{label}: {type(exc).__name__}: {exc}")

        threads = [threading.Thread(target=run_in_thread, args=(label,))
                   for label in ("fixture-concurrent-a", "fixture-concurrent-b")]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(20)
    elif mode == "exceptions":
        marker.set("exception-marker")

        def active_span_id():
            span = sentry_sdk.get_current_scope().span
            return getattr(span, "span_id", None)

        with tracing.start_run_span(
                "invoke_agent PatchTrace",
                {"sentry.op": "gen_ai.invoke_agent",
                 "app.run_id": "fixture-exception-run"}) as root:
            extra["root_span_id"] = root.span_id
            handled = Runner("exceptions",
                             barriers={"lookup_package": threading.Barrier(4)},
                             failures={("lookup_package", "Werkzeug"):
                                       "tool_error"})
            extra["handled_results"] = execute_tool_calls(
                [ToolCall("lookup_package", {"ecosystem": "PyPI", "name": n})
                 for n in ("Flask", "Werkzeug", "click", "gunicorn")],
                handled, "v2", "test-model")
            extra["active_after_handled"] = active_span_id()
            unhandled = Runner("exceptions",
                               barriers={"lookup_package": threading.Barrier(3)},
                               failures={("lookup_package", "Flask-Cors"):
                                         "unexpected"})
            try:
                execute_tool_calls(
                    [ToolCall("lookup_package",
                              {"ecosystem": "PyPI", "name": n})
                     for n in ("itsdangerous", "Flask-Cors",
                               "python-decouple")],
                    unhandled, "v2", "test-model")
                extra["unexpected"] = None
            except RuntimeError as exc:
                extra["unexpected"] = f"RuntimeError: {exc}"
            extra["active_after_unhandled"] = active_span_id()
            # A clean batch afterwards: if either exception left the
            # scope pointing at a finished span, these would hang off it.
            after = Runner("exceptions",
                           barriers={"check_advisories": threading.Barrier(2)})
            extra["after_results"] = execute_tool_calls(
                [ToolCall("check_advisories",
                          {"ecosystem": "PyPI", "name": n, "version": "1.0"})
                 for n in ("Flask", "Werkzeug")],
                after, "v2", "test-model")
            extra["active_after_clean"] = active_span_id()
    elif mode == "two-sequential-runs":
        # The old shared-trace bug in its strongest shape: two runs, one
        # thread, no supplied run id, each with a barrier-held parallel
        # batch so parenting is checked in both traces too.
        for label in ("first", "second"):
            marker.set(f"{label}-marker")
            runner = Runner(label,
                            barriers={"lookup_package": threading.Barrier(4)})
            one_run(label, "v2",
                    [[fetch()],
                     [lookup(n) for n in ("Flask", "Werkzeug",
                                          "click", "gunicorn")]],
                    runner)
    else:
        raise SystemExit(f"unknown expanded scenario {mode!r}")

    sentry_sdk.flush(timeout=10.0)

    def attribute(span, key):
        value = (span.get("attributes") or {}).get(key)
        return value.get("value") if isinstance(value, dict) else value

    spans = []
    for envelope in envelopes:
        for item in envelope.items:
            payload = item.payload.json if item.payload else None
            if isinstance(payload, dict):
                for span in payload.get("items") or []:
                    spans.append({
                        "name": span.get("name"),
                        "trace_id": span.get("trace_id"),
                        "span_id": span.get("span_id"),
                        "parent_span_id": span.get("parent_span_id"),
                        "is_segment": span.get("is_segment"),
                        "status": span.get("status"),
                        "arguments": attribute(span, "gen_ai.tool.call.arguments"),
                        "app.run_id": attribute(span, "app.run_id"),
                        "app.harness": attribute(span, "app.harness"),
                        "app.tool.failed": attribute(span, "app.tool.failed"),
                        "error.type": attribute(span, "error.type"),
                        "segment_id": attribute(span, "sentry.segment.id"),
                        "conversation_id": attribute(span, "gen_ai.conversation.id"),
                        "test_tool": attribute(span, "app.test.tool"),
                        "test_subject": attribute(span, "app.test.subject"),
                        "test_run": attribute(span, "app.test.run"),
                    })
    return {"mode": mode, "spans": spans, "results": results,
            "errors": errors, "extra": extra,
            "sdk_version": sentry_sdk.VERSION}


@unittest.skipUnless(sdk_available("sentry_sdk"), "sentry-sdk not installed")
class SpanParentingTests(unittest.TestCase):
    def test_parallel_tools_are_siblings_under_the_root(self):
        env = {k: v for k, v in os.environ.items()
               if k not in ("GEMINI_API_KEY", "SENTRY_DSN",
                            "SENTRY_TRACE", "SENTRY_BAGGAGE")}
        finished = subprocess.run(
            [sys.executable, str(Path(__file__).resolve()), "--scenario"],
            capture_output=True, text=True, timeout=60, env=env, cwd=ROOT)
        self.assertEqual(finished.returncode, 0, finished.stderr)
        spans = json.loads(finished.stdout)["spans"]

        roots = [s for s in spans if s["is_segment"]]
        self.assertEqual(len(roots), 1, spans)
        root = roots[0]
        tools = [s for s in spans if s["name"].startswith("execute_tool ")]
        children = [s for s in spans if s["name"].startswith("http.client ")]
        self.assertEqual(len(tools), len(LOOKUPS) + len(CHECKS), spans)
        self.assertEqual(len(children), len(tools), spans)
        self.assertTrue(all(s["trace_id"] == root["trace_id"] for s in spans))

        # Every parallel tool hangs off the run root, never off a sibling
        # tool or a sibling's HTTP span.
        wrong = {json.loads(s["arguments"])["name"]: s["parent_span_id"]
                 for s in tools if s["parent_span_id"] != root["span_id"]}
        self.assertEqual(wrong, {}, f"root is {root['span_id']}; spans: {spans}")

        # And each child span hangs off its own tool. Two batches reuse
        # package names, so a child only has to belong to a tool of the
        # same package, and no tool may collect two children.
        by_id = {s["span_id"]: s for s in tools}
        parents = []
        for child in children:
            package = child["name"].removeprefix("http.client ")
            self.assertIn(child["parent_span_id"], by_id, spans)
            self.assertEqual(
                json.loads(by_id[child["parent_span_id"]]["arguments"])["name"],
                package, spans)
            parents.append(child["parent_span_id"])
        self.assertEqual(len(set(parents)), len(tools), spans)



@unittest.skipUnless(sdk_available("sentry_sdk") and sdk_available("google.genai"),
                     "sentry-sdk and google-genai not installed")
class ExpandedSpanParentingTests(unittest.TestCase):
    def scenario(self, mode):
        env = {k: v for k, v in os.environ.items()
               if k not in ("GEMINI_API_KEY", "SENTRY_DSN",
                            "SENTRY_TRACE", "SENTRY_BAGGAGE")}
        finished = subprocess.run(
            [sys.executable, str(Path(__file__).resolve()), "--expanded", mode],
            capture_output=True, text=True, timeout=60, env=env, cwd=ROOT)
        self.assertEqual(finished.returncode, 0, finished.stderr)
        result = json.loads(finished.stdout)
        self.assertEqual(result["errors"], [])
        return result

    def roots(self, spans):
        roots = [s for s in spans if s["is_segment"]]
        self.assertTrue(all(s["app.run_id"] for s in roots), spans)
        self.assertEqual(len({s["app.run_id"] for s in roots}), len(roots))
        return {s["app.run_id"]: s for s in roots}

    def check_tree(self, spans, root, expected):
        """Parent consistency for one trace.

        Every expected tool span hangs off this root and nothing else,
        every HTTP child hangs off its own tool, every span is in this
        trace and segment, and every parent id resolves inside it.
        """
        trace = [s for s in spans if s["trace_id"] == root["trace_id"]]
        self.assertIsNone(root["parent_span_id"])
        self.assertEqual(len(trace), 1 + 2 * len(expected), trace)
        self.assertTrue(all(s["segment_id"] == root["span_id"] for s in trace),
                        trace)
        ids = {s["span_id"] for s in trace}
        self.assertEqual(len(ids), len(trace), trace)
        self.assertTrue(all(s["parent_span_id"] in ids
                            for s in trace if s is not root), trace)

        def tool_key(span):
            args = json.loads(span["arguments"])
            return (span["name"].removeprefix("execute_tool "),
                    args.get("name") or "manifest")

        tools = {tool_key(s): s for s in trace
                 if s["name"].startswith("execute_tool ")}
        self.assertEqual(sorted(tools), sorted(expected), trace)
        wrong = {f"{k[0]}:{k[1]}": s["parent_span_id"]
                 for k, s in tools.items()
                 if s["parent_span_id"] != root["span_id"]}
        self.assertEqual(wrong, {},
                         f"root is {root['span_id']}; spans: {trace}")
        children = {(s["test_tool"], s["test_subject"]): s for s in trace
                    if s["name"] == "http.client"}
        self.assertEqual(sorted(children), sorted(expected), trace)
        for key, child in children.items():
            self.assertEqual(child["parent_span_id"], tools[key]["span_id"],
                             f"{key} HTTP span not under its own tool: {trace}")
        return tools, children

    def check_observations(self, record, root, tools, marker):
        observations = record["runner"]["observations"]
        self.assertEqual(len(observations), len(tools))
        for seen in observations:
            self.assertEqual(seen["marker"], marker, seen)
            self.assertEqual(seen["trace_id"], root["trace_id"], seen)
            self.assertEqual(
                seen["tool_span_id"],
                tools[(seen["tool"], seen["subject"])]["span_id"], seen)
        return observations

    def test_twelve_tool_production_shape_and_context_propagation(self):
        result = self.scenario("twelve")
        spans, (record,) = result["spans"], result["results"]
        roots = self.roots(spans)
        self.assertEqual(set(roots), {"fixture-twelve-run"})
        root = roots["fixture-twelve-run"]
        # Run id correlation: supplied id = response id = root attribute,
        # and the response names the trace the SDK actually used.
        self.assertEqual(record["run_id"], "fixture-twelve-run")
        self.assertEqual(record["sentry_trace_id"], root["trace_id"])
        self.assertEqual(root["conversation_id"], "tab-twelve")
        self.assertEqual(len(spans), 25)  # root + 12 tools + 12 HTTP
        expected = ([("fetch_manifest", "manifest")]
                    + [("lookup_package", n) for n in TWELVE_LOOKUPS]
                    + [("check_advisories", n) for n in TWELVE_CHECKS])
        tools, _ = self.check_tree(spans, root, expected)
        self.assertEqual(
            sum(s["parent_span_id"] == root["span_id"] for s in tools.values()),
            12)
        # The overlap was real, not assumed: the pool cap is four, so the
        # eight lookups peaked at four open at once (two barrier waves)
        # and the three checks were all open together.
        self.assertEqual(record["runner"]["max_active"],
                         {"fetch_manifest": 1, "lookup_package": 4,
                          "check_advisories": 3})
        # Context propagation: every worker saw the run thread's
        # ContextVar, was in this trace, and its active span was the tool
        # span that was serialised. Parallel tools ran off the run thread.
        observations = self.check_observations(record, root, tools,
                                               "twelve-marker")
        run_thread = next(o["thread"] for o in observations
                          if o["tool"] == "fetch_manifest")
        self.assertTrue(all(o["thread"] != run_thread for o in observations
                            if o["tool"] != "fetch_manifest"))

    def test_sequential_v1_order_parenting_and_generated_run_id(self):
        result = self.scenario("sequential")
        spans, (record,) = result["spans"], result["results"]
        root = self.roots(spans)[record["run_id"]]  # generated, still exact
        self.assertEqual(record["sentry_trace_id"], root["trace_id"])
        self.assertEqual(root["app.harness"], "v1")
        expected = [("fetch_manifest", "manifest"),
                    ("lookup_package", "Flask"), ("lookup_package", "Werkzeug"),
                    ("lookup_package", "click"), ("check_advisories", "Flask"),
                    ("check_advisories", "click")]
        tools, _ = self.check_tree(spans, root, expected)
        self.assertEqual([tuple(x) for x in record["runner"]["order"]], expected)
        self.assertEqual(record["runner"]["max_global"], 1)
        observations = self.check_observations(record, root, tools,
                                               "sequential-marker")
        self.assertEqual(len({o["thread"] for o in observations}), 1)

    def test_concurrent_agent_runs_keep_traces_and_contexts_apart(self):
        result = self.scenario("concurrent")
        spans = result["spans"]
        self.assertEqual(len(spans), 22)  # two roots, 5 tools + 5 HTTP each
        roots = self.roots(spans)
        self.assertEqual(set(roots),
                         {"fixture-concurrent-a", "fixture-concurrent-b"})
        self.assertEqual(len({r["trace_id"] for r in roots.values()}), 2)
        expected = [("fetch_manifest", "manifest")] + [
            ("lookup_package", n)
            for n in ("Flask", "Werkzeug", "click", "gunicorn")]
        for record in result["results"]:
            root = roots[record["run_id"]]
            self.assertEqual(record["sentry_trace_id"], root["trace_id"])
            # Same package names in both runs, and all eight lookup spans
            # were open at one barrier: a span in the wrong trace, or a
            # child under the other run's tool, fails here.
            tools, children = self.check_tree(spans, root, expected)
            self.assertTrue(all(c["test_run"] == record["run_id"]
                                for c in children.values()))
            self.assertEqual(record["runner"]["max_active"]["lookup_package"], 4)
            self.check_observations(record, root, tools,
                                    f"{record['run_id']}-marker")

    def test_tool_exceptions_leave_span_status_and_scope_clean(self):
        result = self.scenario("exceptions")
        spans, extra = result["spans"], result["extra"]
        root = self.roots(spans)["fixture-exception-run"]
        self.assertEqual(root["span_id"], extra["root_span_id"])
        expected = ([("lookup_package", n) for n in
                     ("Flask", "Werkzeug", "click", "gunicorn",
                      "itsdangerous", "Flask-Cors", "python-decouple")]
                    + [("check_advisories", n) for n in ("Flask", "Werkzeug")])
        # Failed tools, their siblings and the clean batch after both
        # exceptions all hang off the root; every HTTP span is its own.
        tools, children = self.check_tree(spans, root, expected)

        handled = tools[("lookup_package", "Werkzeug")]
        self.assertEqual(handled["status"], "error")
        self.assertIs(handled["app.tool.failed"], True)
        self.assertEqual(handled["error.type"], "upstream_timeout")
        self.assertEqual(children[("lookup_package", "Werkzeug")]["status"],
                         "error")
        self.assertEqual(extra["handled_results"][1]["error"],
                         "upstream_timeout")
        self.assertEqual(extra["handled_results"][1]["tool"], "lookup_package")
        self.assertTrue(all(r.get("ok") for i, r in
                            enumerate(extra["handled_results"]) if i != 1))

        self.assertEqual(extra["unexpected"],
                         "RuntimeError: stub unexpected tool failure")
        unhandled = tools[("lookup_package", "Flask-Cors")]
        self.assertEqual(unhandled["status"], "error")
        self.assertEqual(children[("lookup_package", "Flask-Cors")]["status"],
                         "error")
        failed = {("lookup_package", "Werkzeug"),
                  ("lookup_package", "Flask-Cors")}
        self.assertTrue(all(s["status"] == "ok" for k, s in tools.items()
                            if k not in failed), tools)
        self.assertTrue(all(s["status"] == "ok" for k, s in children.items()
                            if k not in failed), children)
        self.assertTrue(all(r.get("ok") for r in extra["after_results"]))
        # The run thread's active span was the root again after each batch,
        # not a finished tool or HTTP span.
        self.assertEqual([extra["active_after_handled"],
                          extra["active_after_unhandled"],
                          extra["active_after_clean"]],
                         [root["span_id"]] * 3)

    def test_two_sequential_runs_do_not_share_a_trace(self):
        # Regression for the first production bug, now with parallel
        # batches in both runs: one thread, no supplied ids.
        result = self.scenario("two-sequential-runs")
        spans, records = result["spans"], result["results"]
        self.assertEqual([r["label"] for r in records], ["first", "second"])
        self.assertEqual(len(spans), 22)
        roots = self.roots(spans)
        self.assertEqual(set(roots), {r["run_id"] for r in records})
        self.assertEqual(len({r["trace_id"] for r in roots.values()}), 2)
        expected = [("fetch_manifest", "manifest")] + [
            ("lookup_package", n)
            for n in ("Flask", "Werkzeug", "click", "gunicorn")]
        for record in records:
            root = roots[record["run_id"]]
            self.assertEqual(record["sentry_trace_id"], root["trace_id"])
            tools, children = self.check_tree(spans, root, expected)
            self.assertTrue(all(c["test_run"] == record["label"]
                                for c in children.values()))
            self.check_observations(record, root, tools,
                                    f"{record['label']}-marker")

if __name__ == "__main__":
    if len(sys.argv) == 2 and sys.argv[1] == "--scenario":
        print(json.dumps(_scenario()))
    elif len(sys.argv) == 3 and sys.argv[1] == "--expanded":
        print(json.dumps(_expanded(sys.argv[2])))
    else:
        unittest.main()
