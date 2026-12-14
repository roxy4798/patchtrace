"""End-to-end integration: the real HTTP server, Studio routes, and a
scripted-model run injected only in this test process (see
integration_server.py). No Gemini, no outside network, no production.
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
sys.path.insert(0, str(Path(__file__).resolve().parent))

from patchtrace.config import sdk_available  # noqa: E402

BODY = {"repo": "example/project", "manifest_path": "requirements.txt",
        "harness": "v2", "session_id": "session-1234567890"}


class ServerCase(unittest.TestCase):
    module = None

    @classmethod
    def start(cls):
        cls.server = cls.module.make_server(port=0, host="127.0.0.1")
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def stop(cls):
        cls.server.shutdown(); cls.server.server_close()

    def request(self, path, payload=None, raw=None, headers=None, method=None):
        data = raw if raw is not None else (json.dumps(payload).encode() if payload is not None else None)
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}", data=data,
            headers={"Content-Type": "application/json", **(headers or {})},
            method=method or ("POST" if data else "GET"))
        try:
            # No proxy ever: this is a loopback test server, and a cached
            # proxy opener must not reroute it when the environment changes.
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(req, timeout=20) as r:
                return r.status, dict(r.headers), r.read()
        except urllib.error.HTTPError as exc:
            return exc.code, dict(exc.headers), exc.read()


class StaticAndSecurityTests(ServerCase):
    @classmethod
    def setUpClass(cls):
        cls.env = mock.patch.dict(os.environ, {}, clear=True); cls.env.start()
        from patchtrace import server
        cls.module = server; cls.start()

    @classmethod
    def tearDownClass(cls):
        cls.stop(); cls.env.stop()

    def test_studio_and_allowlisted_assets(self):
        code, headers, page = self.request("/")
        self.assertEqual(code, 200)
        for needle in (b"Agent Forensics Studio", b"/static/data.js",
                       b"/static/run-client.js", b"/static/app.js"):
            self.assertIn(needle, page)
        csp = headers["Content-Security-Policy"]
        for needle in ("script-src 'self'", "font-src 'self'", "connect-src 'self'",
                       "object-src 'none'", "frame-ancestors 'none'"):
            self.assertIn(needle, csp)
        self.assertNotIn("script-src 'self' 'unsafe-inline'", csp)
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        for path, kind in (("/static/app.css", "text/css"),
                           ("/static/app.js", "text/javascript"),
                           ("/static/data.js", "text/javascript"),
                           ("/static/run-client.js", "text/javascript"),
                           ("/static/fonts/Geist-Variable.woff2", "font/woff2"),
                           ("/static/fonts/GeistMono-Variable.woff2", "font/woff2")):
            code, headers, body = self.request(path)
            self.assertEqual((path, code), (path, 200))
            self.assertIn(kind, headers["Content-Type"])
            self.assertTrue(body)

    def test_path_traversal_and_unknown_routes_are_404(self):
        for path in ("/static/../server.py", "/static/%2e%2e/server.py",
                     "/static/..%2fserver.py", "/../patchtrace/server.py",
                     "/static/fonts/../../server.py", "/static/", "/static",
                     "/app.js", "/data.js", "/static/app.js.bak",
                     "/static/fonts/LICENSE.txt", "/api/run", "/api/status/extra"):
            code, _, body = self.request(path)
            self.assertEqual((path, code), (path, 404), body[:200])
            self.assertNotIn(b"RunGuard", body)

    def test_no_credentials_refuses_honestly(self):
        code, _, body = self.request("/api/status")
        status = json.loads(body)
        self.assertEqual(status["gemini"]["label"], "not connected")
        self.assertIsNone(status["deployment"]["commit_sha"])
        code, _, body = self.request("/api/run", BODY,
                                     headers={"Idempotency-Key": "k" * 20})
        self.assertEqual(code, 503)
        data = json.loads(body)
        self.assertEqual(data["code"], "not_configured")
        self.assertIn("nothing was simulated", data["error"])

    def test_weird_inputs_are_refused_before_any_run(self):
        cases = [
            ({"repo": "../etc", "manifest_path": "requirements.txt"}, 400),
            ({"repo": "a/b/c", "manifest_path": "requirements.txt"}, 400),
            ({"repo": "<script>/x", "manifest_path": "requirements.txt"}, 400),
            ({"repo": "a/b", "manifest_path": "../../etc/passwd"}, 400),
            ({"repo": "a/b", "manifest_path": "setup.py"}, 400),
            ({"repo": "a/b", "manifest_path": "requirements.txt", "harness": "v9"}, 400),
            ({"repo": 42, "manifest_path": None}, 400),
            ({}, 400),
        ]
        for payload, want in cases:
            code, _, _ = self.request("/api/run", payload)
            self.assertEqual((payload, code), (payload, want))
        self.assertEqual(self.request("/api/run", raw=b"not json")[0], 400)
        self.assertEqual(self.request("/api/run", raw=b"[1,2]")[0], 400)
        self.assertEqual(self.request("/api/run", raw=b"x" * 9000)[0], 413)
        self.assertEqual(self.request("/api/run", BODY,
                                      headers={"Idempotency-Key": "short"})[0], 400)
        self.assertEqual(self.request("/api/run", BODY,
                                      headers={"Idempotency-Key": "bad key with spaces!!"})[0], 400)
        code, _, _ = self.request("/api/run", raw=b"{}", headers={"Content-Type": "text/plain"})
        self.assertEqual(code, 415)


@unittest.skipUnless(sdk_available("google.genai"), "google-genai not installed")
class ScriptedRunTests(ServerCase):
    @classmethod
    def setUpClass(cls):
        import integration_server
        cls.harness = integration_server
        cls.module = integration_server.install()
        cls.start()

    @classmethod
    def tearDownClass(cls):
        cls.stop()
        os.environ.pop("GEMINI_API_KEY", None)

    def test_1_full_run_fields_and_consistency(self):
        code, _, body = self.request("/api/run", BODY,
                                     headers={"Idempotency-Key": "integration-key-0001"})
        self.assertEqual(code, 200, body[:400])
        self.assertNotIn(b"test-only-dummy", body)  # no secret in the response
        r = json.loads(body)
        self.__class__.result = r
        # Old contract intact.
        for key in ("run_id", "started_at", "completed_at", "repo", "manifest_path",
                    "harness", "model", "plan_markdown", "dependency_count",
                    "tool_calls", "tool_calls_requested", "tool_calls_deduped",
                    "tool_failures", "tool_cache_hits", "tool_retries",
                    "model_steps", "steps", "wall_seconds", "manifest_provenance",
                    "plan_check", "sentry_trace_id", "sentry"):
            self.assertIn(key, r)
        self.assertIsNone(r["sentry_trace_id"])  # not connected, never invented
        ex = r["execution"]
        self.assertEqual(r["manifest_provenance"]["commit_sha"], self.harness.COMMIT)
        self.assertEqual(len(ex["tool_calls"]), r["tool_calls"])
        self.assertEqual(len(ex["dependencies"]), r["dependency_count"])
        self.assertEqual(len(r["steps"]), r["model_steps"])
        self.assertEqual(sum(1 for c in ex["tool_calls"] if c["status"] == "error"),
                         r["tool_failures"])
        for step in r["steps"]:
            self.assertGreaterEqual(step["duration_seconds"], 0)
            self.assertEqual(step["usage"]["total_token_count"],
                             step["usage"]["prompt_token_count"]
                             + step["usage"]["candidates_token_count"])
        for c in ex["tool_calls"]:
            self.assertGreaterEqual(c["duration_seconds"], 0)
            self.assertIn(c["requested_at_step"], (1, 2, 3))
            self.assertNotIn("description", c["result"])  # allowlist, no payloads
        deps = {d["name"]: d for d in ex["dependencies"]}
        self.assertEqual(deps["Flask"]["advisory_status"], "found")
        self.assertEqual(deps["Flask"]["advisory_count"], 2)
        self.assertEqual([a["id"] for a in deps["Flask"]["advisories"]],
                         ["GHSA-test-1", "GHSA-test-2"])
        self.assertEqual(deps["click"]["advisory_status"], "none_found")
        self.assertEqual(deps["gunicorn"]["advisory_status"], "not_checked")
        self.assertIsNone(deps["gunicorn"]["advisory_count"])
        self.assertIsNone(deps["broken-pkg"]["latest_version"])  # failed != zero
        failed = [c for c in ex["tool_calls"] if c["status"] == "error"]
        self.assertEqual([(c["tool"], c["subject"], c["error_code"]) for c in failed],
                         [("lookup_package", "broken-pkg", "http_404")])
        self.assertGreaterEqual(r["plan_check"]["warning_count"], 2)
        self.assertIn("no start offset", ex["note"])

    def test_2_duplicate_key_replays_and_mismatch_is_422(self):
        first = self.__class__.result
        code, headers, body = self.request("/api/run", BODY,
                                            headers={"Idempotency-Key": "integration-key-0001"})
        self.assertEqual(code, 200)
        self.assertEqual(headers.get("X-Idempotent-Replay"), "true")
        self.assertEqual(json.loads(body)["run_id"], first["run_id"])
        self.assertEqual(self.harness.RUNS["count"], 1)  # no second agent
        code, _, body = self.request("/api/run", {**BODY, "harness": "v1"},
                                     headers={"Idempotency-Key": "integration-key-0001"})
        self.assertEqual(code, 422)
        self.assertEqual(json.loads(body)["code"], "idempotency_key_reused")
        self.assertEqual(self.harness.RUNS["count"], 1)

    def test_3_rate_limit_refusal(self):
        for _ in range(6):
            self.module.LIMITER.record("127.0.0.1")
        code, _, body = self.request("/api/run", BODY,
                                     headers={"Idempotency-Key": "integration-key-0002"})
        self.assertEqual(code, 429)
        self.assertEqual(json.loads(body)["code"], "rate_limited")
        self.assertEqual(self.harness.RUNS["count"], 1)


@unittest.skipUnless(sdk_available("google.genai"), "google-genai not installed")
class BusyTests(ServerCase):
    @classmethod
    def setUpClass(cls):
        import integration_server
        cls.gate = threading.Event()
        cls.harness = integration_server
        cls.module = integration_server.install(gate=cls.gate)
        cls.start()

    @classmethod
    def tearDownClass(cls):
        cls.gate.set(); cls.stop()
        os.environ.pop("GEMINI_API_KEY", None)

    def test_409_while_running_then_same_key_replays(self):
        out = {}
        t = threading.Thread(target=lambda: out.update(
            r=self.request("/api/run", BODY, headers={"Idempotency-Key": "busy-key-00000001"})))
        t.start()
        for _ in range(100):
            if json.loads(self.request("/api/status")[2])["run_in_progress"]:
                break
            threading.Event().wait(0.05)
        code, _, body = self.request("/api/run", BODY,
                                     headers={"Idempotency-Key": "busy-key-00000001"})
        self.assertEqual(code, 409)
        busy = json.loads(body)
        self.assertEqual(busy["code"], "run_in_progress")
        code, _, _ = self.request("/api/run", BODY,
                                  headers={"Idempotency-Key": "busy-key-00000002"})
        self.assertEqual(code, 409)  # one run at a time, any key
        self.gate.set(); t.join(20)
        self.assertEqual(out["r"][0], 200)
        self.assertEqual(json.loads(out["r"][2])["run_id"], busy["run_id"])
        code, headers, body = self.request("/api/run", BODY,
                                            headers={"Idempotency-Key": "busy-key-00000001"})
        self.assertEqual((code, headers.get("X-Idempotent-Replay")), (200, "true"))
        self.assertEqual(self.harness.RUNS["count"], 1)


if __name__ == "__main__":
    unittest.main()
