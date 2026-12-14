"""Idempotency, single-flight and the shared OSV retry policy.

No network and no real keys: the agent is a counted stand-in, OSV is a
scripted fetcher, and the server runs on 127.0.0.1 only. Nothing here is
evidence that Gemini, Sentry or OSV really answer.

    python -m unittest discover -s tests -v
"""

from __future__ import annotations

import json
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from patchtrace import server  # noqa: E402
from patchtrace.agent import AgentError, ToolCall, execute_tool_calls  # noqa: E402
from patchtrace.security import RateLimiter, ToolError  # noqa: E402
from patchtrace.tools import ToolRunner  # noqa: E402

REPO = "example/project"
MANIFEST = b"Flask==2.3.3\n"
KEY = "test-key-0000000001"


def runner(harness, osv):
    def fetcher(url, *, timeout, max_bytes, json_body=None, accept="application/json"):
        if "raw.githubusercontent.com" in url:
            return MANIFEST
        if "api.osv.dev" in url:
            return osv(timeout)
        raise ToolError("http_503", "Upstream answered HTTP 503.")

    run = ToolRunner(REPO, "requirements.txt", harness, fetcher=fetcher)
    run.execute("fetch_manifest", {"repo": REPO, "manifest_path": "requirements.txt"})
    return run


def osv_call(run, harness):
    return execute_tool_calls(
        [ToolCall("check_advisories",
                  {"ecosystem": "PyPI", "name": "Flask", "version": "2.3.3"}, "1")],
        run, harness, "test-model")[0]


class OsvPolicyTests(unittest.TestCase):
    def test_same_timeout_retries_and_backoff_in_both_harnesses(self):
        for harness in ("v1", "v2"):
            timeouts = []

            def timed_out(timeout, timeouts=timeouts):
                timeouts.append(timeout)
                raise ToolError("timeout", "Upstream did not answer within 5s.")

            run = runner(harness, timed_out)
            with mock.patch("patchtrace.tools.time.sleep") as sleep:
                result = osv_call(run, harness)
            self.assertEqual(timeouts, [5.0, 5.0, 5.0], harness)
            self.assertEqual([c.args[0] for c in sleep.call_args_list], [0.5, 1.0])
            self.assertEqual(run.retries, 2, harness)
            self.assertEqual(result["advisory_status"], "not_checked")
            self.assertNotIn("advisory_count", result)

    def test_osv_recovers_and_429_is_never_retried(self):
        for harness in ("v1", "v2"):
            attempts = {"n": 0}

            def flaky(timeout, attempts=attempts):
                attempts["n"] += 1
                if attempts["n"] < 3:
                    raise ToolError("http_503", "Upstream answered HTTP 503.")
                return b"{}"

            run = runner(harness, flaky)
            with mock.patch("patchtrace.tools.time.sleep"):
                result = osv_call(run, harness)
            self.assertEqual((attempts["n"], run.retries), (3, 2), harness)
            self.assertEqual((result["advisory_status"], result["advisory_count"]),
                             ("none_found", 0))

            attempts["n"] = 0

            def limited(timeout, attempts=attempts):
                attempts["n"] += 1
                raise ToolError("http_429", "Upstream answered HTTP 429.")

            run = runner(harness, limited)
            with mock.patch("patchtrace.tools.time.sleep") as sleep:
                result = osv_call(run, harness)
            self.assertEqual((attempts["n"], run.retries, sleep.call_count), (1, 0, 0))
            self.assertEqual(result["advisory_status"], "not_checked")

    def test_v2_other_tools_do_not_retry_429(self):
        calls = {"n": 0}

        def fetcher(url, *, timeout, max_bytes, json_body=None, accept="application/json"):
            if "raw.githubusercontent.com" in url:
                return MANIFEST
            if "api.github.com" in url:
                # Commit resolving is one attempt and may fail; it is not
                # the registry call this test counts.
                raise ToolError("http_403", "Upstream answered HTTP 403.")
            calls["n"] += 1
            raise ToolError("http_429", "Upstream answered HTTP 429.")

        run = ToolRunner(REPO, "requirements.txt", "v2", fetcher=fetcher)
        run.execute("fetch_manifest", {"repo": REPO, "manifest_path": "requirements.txt"})
        with mock.patch("patchtrace.tools.time.sleep"), self.assertRaises(ToolError):
            run.execute("lookup_package", {"ecosystem": "PyPI", "name": "Flask"})
        self.assertEqual((calls["n"], run.retries), (1, 0))


class RunGuardUnitTests(unittest.TestCase):
    def test_ttl_and_bound(self):
        now = [0.0]
        guard = server.RunGuard(clock=lambda: now[0], ttl=60, max_entries=2)
        for i in range(3):
            action, _ = guard.claim(f"key-{i:016d}", f"fp{i}")
            self.assertEqual(action, "start")
            guard.finish(f"key-{i:016d}", 200, {"i": i})
            now[0] += 1
        self.assertLessEqual(len(guard._entries), 2)
        now[0] += 120  # everything finished has expired
        action, _ = guard.claim("key-0000000000000002", "fp2")
        self.assertEqual(action, "start")  # expired means a genuinely new run
        guard.release("key-0000000000000002")
        self.assertFalse(guard.run_in_progress)


class RunEndpointTests(unittest.TestCase):
    """The real HTTP server, a counted stand-in agent, no outside calls."""

    @classmethod
    def setUpClass(cls):
        cls.env = mock.patch.dict(os.environ, {"GEMINI_API_KEY": "fixture-not-a-real-key"})
        cls.env.start()
        cls.sdk = mock.patch.object(server, "sdk_available", return_value=True)
        cls.sdk.start()
        cls.server = server.make_server(port=0, host="127.0.0.1")
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.sdk.stop()
        cls.env.stop()

    def setUp(self):
        server.GUARD = server.RunGuard()
        server.LIMITER = RateLimiter(limit=6, window_seconds=600)
        server.GLOBAL_LIMITER = RateLimiter(limit=12, window_seconds=3600)
        self.calls = {"n": 0}
        self.gate = None
        self.failure = None
        self.agent = mock.patch.object(server, "run_agent", self.fake_agent)
        self.agent.start()
        self.addCleanup(self.agent.stop)

    def fake_agent(self, repo, manifest_path, harness, session_id=None, run_id=None):
        self.calls["n"] += 1
        self.calls.setdefault("run_ids", []).append(run_id)
        if self.gate is not None:
            self.gate[0].set()          # the run has started
            self.gate[1].wait(10)       # hold the slot until the test lets go
        if self.failure:
            raise self.failure
        return {"run_id": run_id, "repo": repo, "manifest_path": manifest_path,
                "harness": harness, "plan_markdown": "stand-in", "tool_calls": 0}

    def post(self, key=KEY, harness="v1", content_type="application/json"):
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/api/run",
            data=json.dumps({"repo": REPO, "manifest_path": "requirements.txt",
                             "harness": harness}).encode(),
            headers={"Content-Type": content_type,
                     **({"Idempotency-Key": key} if key else {})},
            method="POST")
        try:
            with urllib.request.urlopen(request, timeout=15) as response:
                return response.status, json.loads(response.read()), response.headers
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read()), exc.headers

    def get(self, path):
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}{path}", timeout=5) as r:
            return r.status, json.loads(r.read())

    def test_duplicate_while_running_and_replay_after(self):
        self.gate = (threading.Event(), threading.Event())
        first = {}
        thread = threading.Thread(
            target=lambda: first.update(zip(("code", "body", "h"), self.post())))
        thread.start()
        self.assertTrue(self.gate[0].wait(5))
        self.assertTrue(self.get("/api/status")[1]["run_in_progress"])
        self.assertEqual(self.get("/healthz"), (200, {"ok": True}))
        code, body, _ = self.post()  # same key, same payload, still running
        self.assertEqual((code, body["code"]), (409, "run_in_progress"))
        self.assertEqual(self.calls["n"], 1)
        self.gate[1].set()
        thread.join(10)
        self.assertEqual(first["code"], 200)
        self.assertEqual(body["run_id"], first["body"]["run_id"])
        # The guard made the id and handed that same id to the agent.
        self.assertEqual(self.calls["run_ids"], [first["body"]["run_id"]])
        self.assertIn("started_at", first["body"])
        self.assertIn("completed_at", first["body"])

        # Even with both limiters exhausted, a replay is served, not run.
        server.LIMITER = RateLimiter(limit=0, window_seconds=600)
        server.GLOBAL_LIMITER = RateLimiter(limit=0, window_seconds=3600)
        code, replay, headers = self.post()
        self.assertEqual(code, 200)
        self.assertEqual(replay, first["body"])
        self.assertEqual(headers.get("X-Idempotent-Replay"), "true")
        self.assertEqual(self.calls["n"], 1)

    def test_different_and_keyless_runs_cannot_run_at_once(self):
        self.gate = (threading.Event(), threading.Event())
        thread = threading.Thread(target=lambda: self.post(key=None))
        thread.start()
        self.assertTrue(self.gate[0].wait(5))
        for key, harness in ((None, "v1"), ("other-key-000000001", "v2")):
            code, body, _ = self.post(key=key, harness=harness)
            self.assertEqual((code, body["code"]), (409, "run_in_progress"))
        self.assertEqual(self.calls["n"], 1)
        self.gate[1].set()
        thread.join(10)
        self.gate = None
        self.assertEqual(self.post(key=None)[0], 200)  # sequential is fine
        self.assertEqual(self.calls["n"], 2)

    def test_key_reuse_for_another_payload_and_bad_key(self):
        self.assertEqual(self.post()[0], 200)
        code, body, _ = self.post(harness="v2")
        self.assertEqual((code, body["code"]), (422, "idempotency_key_reused"))
        code, body, _ = self.post(key="short")
        self.assertEqual((code, body["code"]), (400, "invalid_idempotency_key"))
        self.assertEqual(self.calls["n"], 1)

    def test_agent_error_is_remembered_so_quota_is_not_spent_twice(self):
        self.failure = AgentError("model_call_failed", "stand-in failure")
        code, body, _ = self.post()
        self.assertEqual((code, body["code"]), (502, "model_call_failed"))
        code, replay, _ = self.post()
        self.assertEqual((code, replay), (502, body))
        self.assertEqual(self.calls["n"], 1)
        self.failure = None
        self.assertEqual(self.post(key="fresh-key-0000000001")[0], 200)

    def test_rate_limit_refusal_is_not_stored(self):
        server.GLOBAL_LIMITER = RateLimiter(limit=0, window_seconds=3600)
        self.assertEqual(self.post()[0], 429)
        server.GLOBAL_LIMITER = RateLimiter(limit=12, window_seconds=3600)
        self.assertEqual(self.post()[0], 200)  # same key, no run had been made
        self.assertEqual(self.calls["n"], 1)

    def test_per_address_refusal_does_not_spend_the_global_limit(self):
        # The independent audit's probe: the global limiter used to be
        # recorded first, so refused requests drained the global hour.
        server.LIMITER = RateLimiter(limit=1, window_seconds=600)
        self.assertEqual(self.post()[0], 200)
        for i in (2, 3, 4):
            self.assertEqual(self.post(key=f"refused-key-{i:08d}")[0], 429)
        self.assertEqual(len(server.GLOBAL_LIMITER._hits["all"]), 1)
        self.assertEqual(self.calls["n"], 1)
        server.LIMITER.limit = 6  # the address window moves on
        self.assertEqual(self.post(key="refused-key-00000002")[0], 200)
        self.assertEqual(len(server.GLOBAL_LIMITER._hits["all"]), 2)

    def test_global_refusal_does_not_spend_the_per_address_limit(self):
        server.GLOBAL_LIMITER = RateLimiter(limit=1, window_seconds=3600)
        self.assertEqual(self.post()[0], 200)
        for i in (2, 3):
            self.assertEqual(self.post(key=f"refused-key-{i:08d}")[0], 429)
        self.assertEqual([len(h) for h in server.LIMITER._hits.values()], [1])
        self.assertEqual(self.calls["n"], 1)
        server.GLOBAL_LIMITER.limit = 12
        self.assertEqual(self.post(key="refused-key-00000002")[0], 200)

    def test_exception_after_the_claim_frees_the_slot(self):
        # The independent audit's probe: get_settings raises once, after the
        # slot was claimed. The in-progress entry never expires, so a leaked
        # slot would refuse every later run until a restart.
        with mock.patch.object(server, "get_settings",
                               side_effect=RuntimeError("stand-in")):
            code, body, _ = self.post()
        self.assertEqual((code, body["code"]), (500, "run_not_started"))
        self.assertIn("run_id", body)  # this server's final answer, not a proxy
        self.assertFalse(server.GUARD.run_in_progress)
        self.assertEqual(self.calls["n"], 0)  # the agent was never called
        self.assertEqual(self.post()[0], 200)  # same key: nothing was stored
        self.assertEqual(self.post(key="fresh-key-0000000001")[0], 200)
        self.assertEqual(self.calls["n"], 2)

        # Same guarantee when the limiter is the thing that raises.
        with mock.patch.object(server, "_spend_rate_limit",
                               side_effect=RuntimeError("stand-in")):
            code, body, _ = self.post(key="fresh-key-0000000002")
        self.assertEqual((code, body["code"]), (500, "run_not_started"))
        self.assertFalse(server.GUARD.run_in_progress)
        self.assertEqual(self.post(key="fresh-key-0000000002")[0], 200)

    def test_content_type_must_be_json_not_merely_mention_it(self):
        self.assertEqual(
            self.post(content_type="text/plain; x=application/json")[0], 415)
        self.assertEqual(self.calls["n"], 0)
        self.assertEqual(
            self.post(content_type="application/json; charset=utf-8")[0], 200)


if __name__ == "__main__":
    unittest.main()
