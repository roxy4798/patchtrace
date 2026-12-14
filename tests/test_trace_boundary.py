"""One trace and one run id per agent run, with the real Sentry SDK offline.

The first two real runs shared a trace id: a root span takes its trace id
from the scope's propagation context, nothing resets that context when a
span ends, this standard-library server has no framework integration to
reset it per request, and the SDK's default threading integration forks
the main thread's scopes -- propagation context object included -- into
every request thread. Those spans also had no ``run_id``, so a span could
only be matched to its HTTP response by harness and time.

Each scenario runs in a subprocess, because initialising Sentry is
process-global and the rest of the suite must stay uninitialised. The SDK
is real, with its default integrations, but the transport keeps envelopes
in memory and the DSN points at example.invalid, so nothing leaves the
machine. The model client is scripted and the tool runner is a stub, so
no model call and no outside network call happen (the server scenario
talks to 127.0.0.1 only); ``run_agent`` itself, its root span, its tool
spans, and in the server scenario the real ``Handler`` and ``RunGuard``
are the real code. A thin wrapper only injects the scripted client and
stub runner into the real ``run_agent`` and records the id the guard
handed it.

Production has one run slot, so concurrent HTTP requests must not make a
second execution at all; that is what the server scenario proves. The
concurrent ``run_agent`` scenario is function-level only -- two calls held
inside their root spans at the same time with a barrier -- and proves the
contexts stay apart if the function is ever called that way. It is not a
claim that the server runs agents in parallel.

Model spans from the Google Gen AI integration are not covered here: they
start while the root span is active, so the SDK gives them the root's
trace id, but that is SDK behaviour this test does not exercise. Sentry's
UI and any deployed environment are likewise not covered.

    python -m unittest tests.test_trace_boundary -v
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

REPO = "example/project"
SESSION = "tab-session-1"


# --------------------------------------------------------------------------
# Scenario side: only runs in the subprocess, never on import
# --------------------------------------------------------------------------


def _scenario(mode: str) -> dict:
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
    # them: the threading integration is half of the bug being tested.
    sentry_sdk.init(
        dsn="https://0123456789abcdef0123456789abcdef@o0.example.invalid/1",
        traces_sample_rate=1.0,
        transport=MemoryTransport(),
    )

    from google.genai import types

    from patchtrace import tracing
    from patchtrace.agent import run_agent

    tracing._state["initialised"] = True

    def collect_spans():
        def attribute(span, key):
            value = (span.get("attributes") or {}).get(key)
            return value.get("value") if isinstance(value, dict) else value

        raw = []
        with lock:
            snapshot = list(envelopes)
        for envelope in snapshot:
            for item in envelope.items:
                payload = item.payload.json if item.payload else None
                if isinstance(payload, dict):
                    raw.extend(payload.get("items") or [])
        return [{
            "name": span.get("name"),
            "trace_id": span.get("trace_id"),
            "span_id": span.get("span_id"),
            "parent_span_id": span.get("parent_span_id"),
            "is_segment": span.get("is_segment"),
            "start_timestamp": span.get("start_timestamp"),
            "app.harness": attribute(span, "app.harness"),
            "app.run_id": attribute(span, "app.run_id"),
            "gen_ai.conversation.id": attribute(span, "gen_ai.conversation.id"),
        } for span in raw]

    class FakeRunner:
        def __init__(self, on_fetch=None):
            self.repo = REPO
            self.manifest_path = "requirements.txt"
            self.dependency_count = 2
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
            self._lock = threading.Lock()
            self._on_fetch = on_fetch

        def note_requested(self, requested, deduped=0):
            self.tool_calls_requested += requested
            self.tool_calls_deduped += deduped

        def execute(self, name, args):
            # The hook runs inside the fetch tool span, so inside the root
            # span too: a barrier or gate here holds a genuinely open run.
            if name == "fetch_manifest" and self._on_fetch is not None:
                self._on_fetch()
            with self._lock:
                self.tool_calls += 1
            return SimpleNamespace(result={"ok": True, "tool": name}, cache_hit=False)

    def make_client(fail=False):
        def response(calls=None, text=None):
            parts = [types.Part.from_text(text=text)] if text else [
                types.Part.from_function_call(name=c.name, args=c.args) for c in calls]
            return SimpleNamespace(
                function_calls=calls,
                candidates=[SimpleNamespace(
                    content=types.Content(role="model", parts=parts),
                    finish_reason=types.FinishReason.STOP)],
                text=text,
                usage_metadata=SimpleNamespace(prompt_token_count=10,
                                               candidates_token_count=5,
                                               total_token_count=15))

        # A parallel lookup batch in v2, so tool spans from worker threads
        # are part of what has to stay inside the run's trace.
        script = [
            response([SimpleNamespace(
                name="fetch_manifest",
                args={"repo": REPO, "manifest_path": "requirements.txt"}, id="a")]),
            response([
                SimpleNamespace(name="lookup_package",
                                args={"ecosystem": "PyPI", "name": "Flask"}, id="b"),
                SimpleNamespace(name="lookup_package",
                                args={"ecosystem": "PyPI", "name": "Werkzeug"}, id="c"),
            ]),
            response(text="## Summary\nTwo packages reviewed."),
        ]

        class Models:
            def generate_content(self, *, model, contents, config):
                if fail:
                    raise RuntimeError("scripted model failure")
                return script.pop(0)

        return SimpleNamespace(models=Models())

    def one_run(harness, session_id=None, run_id=None, on_fetch=None, fail=False):
        return run_agent(REPO, "requirements.txt", harness, session_id=session_id,
                         run_id=run_id, client=make_client(fail=fail),
                         runner=FakeRunner(on_fetch), model="test-model")

    errors = []
    results = []
    extra = {}

    def tracked(label, harness, **kwargs):
        result = one_run(harness, **kwargs)
        with lock:
            results.append({"label": label, "run_id": result["run_id"],
                            "harness": result["harness"],
                            "sentry_trace_id": result["sentry_trace_id"]})
        return result

    def guard(fn, *args):
        try:
            fn(*args)
        except Exception as exc:  # reported to the parent, never swallowed
            errors.append(f"{type(exc).__name__}: {exc}")

    if mode == "threads":
        # What socketserver.ThreadingMixIn.process_request does per
        # connection: a new threading.Thread, started from the thread
        # that is serving. Sequential runs, separate request threads, and
        # no run id supplied, as a direct call has no guard.
        for label, harness in (("first", "v1"), ("second", "v2")):
            thread = threading.Thread(target=guard, args=(tracked, label, harness))
            thread.start()
            thread.join()
    elif mode == "same-thread":
        # A keep-alive connection serving two requests, and the shape of
        # scripts/run_before_after.py: two runs, one thread, no guard id.
        def both():
            tracked("first", "v1")
            tracked("second", "v2")
        thread = threading.Thread(target=guard, args=(both,))
        thread.start()
        thread.join()
    elif mode == "session":
        def three():
            tracked("first", "v1", session_id=SESSION)
            tracked("second", "v2", session_id=SESSION)
            tracked("third", "v1", session_id=None)
        thread = threading.Thread(target=guard, args=(three,))
        thread.start()
        thread.join()
    elif mode == "concurrent":
        # Function level only; the server never allows this (see "server").
        # The barrier is met inside both fetch spans, so both root spans
        # are provably open at once before either v2 lookup pool starts.
        barrier = threading.Barrier(2)

        def meet():
            barrier.wait(timeout=10)

        threads = [threading.Thread(
            target=guard,
            args=(lambda label=label: tracked(label, "v2", on_fetch=meet),))
            for label in ("a", "b")]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(15)
    elif mode == "error":
        from patchtrace.agent import AgentError

        try:
            one_run("v1", run_id="fixture-run-id-error", fail=True)
        except AgentError as exc:
            extra["error_code"] = exc.code
    elif mode == "server":
        import urllib.error
        import urllib.request

        # Only so the Handler's configured check passes; the wrapper below
        # always injects the scripted client, so no SDK client is made.
        os.environ["GEMINI_API_KEY"] = "fixture-not-a-real-key"
        from patchtrace import server

        server.GUARD = server.RunGuard()
        # The scenario's stdout is its JSON answer; keep request logs out.
        server.Handler.log_message = lambda *args, **kwargs: None
        started, release = threading.Event(), threading.Event()
        executions = []

        def gated_agent(repo, manifest_path, harness, session_id=None, run_id=None):
            with lock:
                executions.append(run_id)

            def hold():
                started.set()
                if not release.wait(10):
                    raise RuntimeError("test gate was never released")

            return run_agent(repo, manifest_path, harness, session_id=session_id,
                             run_id=run_id, client=make_client(),
                             runner=FakeRunner(hold), model="test-model")

        server.run_agent = gated_agent
        httpd = server.make_server(port=0, host="127.0.0.1")
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        port = httpd.server_address[1]

        def post(key, harness):
            request = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/run",
                data=json.dumps({"repo": REPO, "manifest_path": "requirements.txt",
                                 "harness": harness}).encode(),
                headers={"Content-Type": "application/json",
                         "Idempotency-Key": key},
                method="POST")
            try:
                with urllib.request.urlopen(request, timeout=15) as response:
                    return {"code": response.status,
                            "body": json.loads(response.read()),
                            "replay": response.headers.get("X-Idempotent-Replay")}
            except urllib.error.HTTPError as exc:
                return {"code": exc.code, "body": json.loads(exc.read()),
                        "replay": exc.headers.get("X-Idempotent-Replay")}

        key = "trace-test-key-00000001"
        try:
            first = {}
            thread = threading.Thread(
                target=lambda: guard(lambda: first.update(post(key, "v2"))))
            thread.start()
            if not started.wait(10):
                raise RuntimeError("the gated run never started")
            # Same key and payload while it runs, then a different request:
            # one slot, so neither may start a second execution.
            extra["duplicate_running"] = post(key, "v2")
            extra["other_running"] = post("trace-test-key-00000002", "v1")
            with lock:
                extra["executions_while_running"] = list(executions)
            release.set()
            thread.join(15)
            extra["first"] = first
            extra["replay"] = post(key, "v2")
            sentry_sdk.flush(timeout=10.0)
            spans = collect_spans()
            with lock:
                extra["executions_after_replay"] = list(executions)
            extra["spans_after_replay"] = {
                "count": len(spans),
                "trace_ids": sorted({s["trace_id"] for s in spans}),
            }
            # A genuinely new sequential run in the same server process.
            extra["second"] = post("trace-test-key-00000003", "v1")
            with lock:
                extra["executions"] = list(executions)
        finally:
            release.set()
            httpd.shutdown()
            httpd.server_close()
    else:
        raise SystemExit(f"unknown scenario {mode!r}")

    sentry_sdk.flush(timeout=10.0)
    return {"mode": mode, "errors": errors, "results": results,
            "extra": extra, "spans": collect_spans()}


# --------------------------------------------------------------------------
# Test side
# --------------------------------------------------------------------------


@unittest.skipUnless(sdk_available("sentry_sdk") and sdk_available("google.genai"),
                     "sentry-sdk and google-genai not installed")
class TraceBoundaryTests(unittest.TestCase):
    def scenario(self, mode):
        env = {k: v for k, v in os.environ.items()
               if k not in ("GEMINI_API_KEY", "SENTRY_DSN",
                            "SENTRY_TRACE", "SENTRY_BAGGAGE")}
        finished = subprocess.run(
            [sys.executable, str(Path(__file__).resolve()), "--scenario", mode],
            capture_output=True, text=True, timeout=60, env=env, cwd=ROOT)
        self.assertEqual(finished.returncode, 0, finished.stderr)
        result = json.loads(finished.stdout)
        self.assertEqual(result["errors"], [])
        return result

    def roots_by_run_id(self, spans):
        roots = [s for s in spans if s["is_segment"]]
        self.assertTrue(all(s["app.run_id"] for s in roots))
        self.assertEqual(len({s["app.run_id"] for s in roots}), len(roots))
        return {s["app.run_id"]: s for s in roots}

    def check_tree(self, spans, root):
        """Three tool children, same trace, parented to this root alone."""
        self.assertIsNone(root["parent_span_id"])
        children = [s for s in spans if s["parent_span_id"] == root["span_id"]]
        self.assertEqual(sorted(s["name"] for s in children),
                         ["execute_tool fetch_manifest",
                          "execute_tool lookup_package",
                          "execute_tool lookup_package"])
        self.assertTrue(all(s["trace_id"] == root["trace_id"] for s in children))
        self.assertTrue(all(not s["is_segment"] for s in children))

    def check_two_runs(self, result):
        spans, runs = result["spans"], result["results"]
        self.assertEqual([r["label"] for r in runs], ["first", "second"])
        self.assertEqual([r["harness"] for r in runs], ["v1", "v2"])
        # No id was supplied: run_agent made one per execution, returned it,
        # and the span carries that same id.
        self.assertNotEqual(runs[0]["run_id"], runs[1]["run_id"])
        roots = self.roots_by_run_id(spans)
        self.assertEqual(set(roots), {r["run_id"] for r in runs})
        self.assertEqual(len(spans), 8)
        self.assertNotEqual(roots[runs[0]["run_id"]]["trace_id"],
                            roots[runs[1]["run_id"]]["trace_id"])
        for run in runs:
            root = roots[run["run_id"]]
            self.assertEqual(root["app.harness"], run["harness"])
            # The response names the trace the SDK actually put it in.
            self.assertEqual(run["sentry_trace_id"], root["trace_id"])
            self.check_tree(spans, root)

    def test_separate_request_threads_get_separate_traces(self):
        self.check_two_runs(self.scenario("threads"))

    def test_two_runs_on_one_thread_get_separate_traces(self):
        self.check_two_runs(self.scenario("same-thread"))

    def test_session_groups_runs_without_sharing_a_trace_or_leaking(self):
        result = self.scenario("session")
        roots = self.roots_by_run_id(result["spans"])
        ordered = [roots[r["run_id"]] for r in result["results"]]
        self.assertEqual(len(ordered), 3)
        self.assertEqual(len({r["trace_id"] for r in ordered}), 3)
        self.assertEqual([r["gen_ai.conversation.id"] for r in ordered],
                         [SESSION, SESSION, None])
        for root in ordered:
            self.check_tree(result["spans"], root)

    def test_concurrent_run_agent_calls_keep_contexts_apart(self):
        # Function level only: production's one slot refuses this over HTTP.
        result = self.scenario("concurrent")
        spans, runs = result["spans"], result["results"]
        self.assertEqual({r["label"] for r in runs}, {"a", "b"})
        self.assertTrue(all(r["harness"] == "v2" for r in runs))
        roots = self.roots_by_run_id(spans)
        self.assertEqual(set(roots), {r["run_id"] for r in runs})
        self.assertEqual(len(spans), 8)
        self.assertEqual(len({r["trace_id"] for r in roots.values()}), 2)
        for root in roots.values():
            # Includes the two lookup spans from this run's own thread pool.
            self.check_tree(spans, root)

    def test_failed_run_span_still_carries_the_supplied_run_id(self):
        result = self.scenario("error")
        self.assertEqual(result["extra"]["error_code"], "model_call_failed")
        self.assertEqual(len(result["spans"]), 1)
        root = result["spans"][0]
        self.assertTrue(root["is_segment"])
        self.assertEqual(root["app.run_id"], "fixture-run-id-error")

    def test_server_one_slot_409_replay_and_sequential_traces(self):
        result = self.scenario("server")
        extra, spans = result["extra"], result["spans"]
        first, second = extra["first"], extra["second"]

        self.assertEqual(first["code"], 200)
        # Duplicate while running: clean 409 naming the run in progress.
        duplicate = extra["duplicate_running"]
        self.assertEqual((duplicate["code"], duplicate["body"]["code"]),
                         (409, "run_in_progress"))
        self.assertEqual(duplicate["body"]["run_id"], first["body"]["run_id"])
        # A different request while running: clean 409, no run of its own.
        other = extra["other_running"]
        self.assertEqual((other["code"], other["body"]["code"]),
                         (409, "run_in_progress"))
        self.assertNotIn("run_id", other["body"])
        self.assertEqual(extra["executions_while_running"],
                         [first["body"]["run_id"]])

        # Duplicate after finishing: the same outcome, no second execution
        # and no second trace (4 spans, 1 trace, after the replay).
        self.assertEqual(extra["replay"]["code"], 200)
        self.assertEqual(extra["replay"]["body"], first["body"])
        self.assertEqual(extra["replay"]["replay"], "true")
        self.assertEqual(extra["executions_after_replay"],
                         [first["body"]["run_id"]])
        self.assertEqual(extra["spans_after_replay"]["count"], 4)
        self.assertEqual(len(extra["spans_after_replay"]["trace_ids"]), 1)

        # Then a new sequential run in the same process: the guard handed
        # the agent exactly the ids the responses carry, the spans carry
        # those same ids, and the traces differ.
        self.assertEqual(second["code"], 200)
        self.assertNotEqual(first["body"]["run_id"], second["body"]["run_id"])
        self.assertEqual(extra["executions"],
                         [first["body"]["run_id"], second["body"]["run_id"]])
        self.assertIn("started_at", first["body"])
        self.assertIn("completed_at", first["body"])
        roots = self.roots_by_run_id(spans)
        self.assertEqual(set(roots), {first["body"]["run_id"],
                                      second["body"]["run_id"]})
        self.assertEqual(len(spans), 8)
        self.assertNotEqual(roots[first["body"]["run_id"]]["trace_id"],
                            roots[second["body"]["run_id"]]["trace_id"])
        self.assertEqual(roots[first["body"]["run_id"]]["app.harness"], "v2")
        self.assertEqual(roots[second["body"]["run_id"]]["app.harness"], "v1")
        for root in roots.values():
            self.check_tree(spans, root)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--scenario":
        print(json.dumps(_scenario(sys.argv[2])))
    else:
        unittest.main()
