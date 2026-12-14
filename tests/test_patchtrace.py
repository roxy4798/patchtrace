"""PatchTrace tests. Standard library only, no network, no keys.

Fixtures live here and nowhere else: the application has no sample data,
no simulated run, and no fallback plan.

    python -m unittest discover -s tests -v
"""

from __future__ import annotations

import http.client
import importlib.util
import io
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from patchtrace.agent import ToolCall, execute_tool_calls  # noqa: E402
from patchtrace.config import get_settings, sdk_available  # noqa: E402
from patchtrace.manifests import parse_package_json, parse_requirements  # noqa: E402
from patchtrace.security import (  # noqa: E402
    RateLimiter,
    ToolError,
    ValidationError,
    assert_allowed_url,
    fetch_bytes,
    read_limited,
    redact,
    validate_manifest_path,
    validate_package_name,
    validate_repo,
    validate_session_id,
    validate_version,
)
from patchtrace.tools import TIMEOUTS, ToolRunner, shape_npm, shape_osv, shape_pypi  # noqa: E402

REPO = "example/project"
REQUIREMENTS = """# a comment
Flask==2.3.3
Werkzeug==2.3.8  # inline comment
requests>=2.31,<3
uvicorn[standard]>=0.30; python_version >= "3.9"
unpinned-thing
-r other.txt
git+https://example.invalid/repo.git
Flask==2.3.3
"""


def pypi_payload(name="Flask", version="3.1.3"):
    return {
        "info": {
            "name": name,
            "version": version,
            "summary": "A web framework.",
            "requires_python": ">=3.9",
            "author": "Someone",
            "license": "BSD",
            "classifiers": ["Programming Language :: Python"] * 30,
            "requires_dist": ["Werkzeug>=3.1"] * 30,
            "project_urls": {"Homepage": "https://example.invalid"},
            "description": "Long readme text. " * 2000,
        },
        "releases": {f"1.{i}": [] for i in range(60)},
    }


class FakeFetcher:
    """Counts calls and answers from a dict of URL fragments."""

    def __init__(self, routes):
        self.routes = routes
        self.calls = []
        self.lock = threading.Lock()

    def __call__(self, url, *, timeout, max_bytes, json_body=None, accept="application/json"):
        with self.lock:
            self.calls.append((url, json_body))
        for fragment, answer in self.routes.items():
            if fragment in url:
                if callable(answer):
                    return answer(url, json_body)
                return answer if isinstance(answer, bytes) else json.dumps(answer).encode()
        raise ToolError("http_404", "Upstream answered HTTP 404.")


def runner_with_manifest(harness="v2", extra=None):
    routes = {"raw.githubusercontent.com": REQUIREMENTS.encode()}
    routes.update(extra or {})
    fetcher = FakeFetcher(routes)
    runner = ToolRunner(REPO, "requirements.txt", harness, fetcher=fetcher)
    runner.execute("fetch_manifest", {"repo": REPO, "manifest_path": "requirements.txt"})
    return runner, fetcher


# --------------------------------------------------------------------------


class ParserTests(unittest.TestCase):
    def test_requirements(self):
        parsed = parse_requirements(REQUIREMENTS)
        names = [d["name"] for d in parsed["dependencies"]]
        self.assertEqual(names, ["Flask", "Werkzeug", "requests", "uvicorn", "unpinned-thing"])
        flask, _, requests, _, unpinned = parsed["dependencies"]
        self.assertEqual((flask["declared"], flask["check_version"], flask["pinned"]),
                         ("==2.3.3", "2.3.3", True))
        self.assertEqual((requests["check_version"], requests["pinned"]), ("2.31", False))
        self.assertIsNone(unpinned["check_version"])
        self.assertIn("pip option line", parsed["skipped"])
        self.assertFalse(parsed["truncated"])

    def test_requirements_cap_is_reported(self):
        parsed = parse_requirements("\n".join(f"pkg{i}==1.0" for i in range(20)))
        self.assertEqual(len(parsed["dependencies"]), 8)
        self.assertEqual(parsed["total_found"], 20)
        self.assertTrue(parsed["truncated"])

    def test_package_json(self):
        parsed = parse_package_json(json.dumps({
            "name": "demo",
            "dependencies": {"express": "^4.18.2", "@scope/lib": "1.2.3", "local": "file:../x"},
            "devDependencies": {"jest": "~29.7.0"},
        }))
        self.assertEqual(parsed["ecosystem"], "npm")
        by_name = {d["name"]: d for d in parsed["dependencies"]}
        self.assertEqual(by_name["express"]["check_version"], "4.18.2")
        self.assertTrue(by_name["@scope/lib"]["pinned"])
        self.assertEqual(by_name["jest"]["group"], "devDependencies")
        self.assertNotIn("local", by_name)

    def test_package_json_must_be_json(self):
        with self.assertRaises(ToolError):
            parse_package_json("not json {")


class ValidationTests(unittest.TestCase):
    def test_repo(self):
        self.assertEqual(validate_repo(" heroku/python-getting-started "),
                         "heroku/python-getting-started")
        for bad in ["owner", "a/b/c", "https://github.com/a/b", "../etc", "a/..",
                    "-bad/repo", "a/repo.git", "a/b?x=1", "", None, 42]:
            with self.subTest(bad=bad), self.assertRaises(ValidationError):
                validate_repo(bad)

    def test_manifest_path(self):
        self.assertEqual(validate_manifest_path("app/requirements.txt"), "app/requirements.txt")
        self.assertEqual(validate_manifest_path("package.json"), "package.json")
        for bad in ["../requirements.txt", "/etc/requirements.txt", "app//requirements.txt",
                    "app/%2e%2e/requirements.txt", "requirements.txt?token=x",
                    "setup.py", "app\\requirements.txt", "a:b/requirements.txt",
                    "requirements.txt#frag", "", None]:
            with self.subTest(bad=bad), self.assertRaises(ValidationError):
                validate_manifest_path(bad)

    def test_package_names_and_versions(self):
        self.assertEqual(validate_package_name("PyPI", "Flask-Cors"), "Flask-Cors")
        self.assertEqual(validate_package_name("npm", "@scope/lib"), "@scope/lib")
        for ecosystem, bad in [("PyPI", "a/b"), ("PyPI", "a!!"), ("PyPI", "-flask"),
                               ("npm", "Express"), ("npm", "../x"), ("npm", "a b")]:
            with self.subTest(bad=bad), self.assertRaises(ValidationError):
                validate_package_name(ecosystem, bad)
        self.assertEqual(validate_version("2.3.8"), "2.3.8")
        for bad in ["^2.3.8", "latest", "2.3.8; rm", "", None]:
            with self.subTest(bad=bad), self.assertRaises(ValidationError):
                validate_version(bad)

    def test_session_id(self):
        self.assertIsNone(validate_session_id(None))
        self.assertIsNone(validate_session_id(""))
        self.assertEqual(validate_session_id("123e4567-e89b-12d3-a456-426614174000"),
                         "123e4567-e89b-12d3-a456-426614174000")
        with self.assertRaises(ValidationError):
            validate_session_id("x" * 200)

    def test_allowlist(self):
        for url in ["https://pypi.org/pypi/Flask/json",
                    "https://raw.githubusercontent.com/a/b/HEAD/requirements.txt",
                    "https://registry.npmjs.org/express/latest",
                    "https://api.osv.dev/v1/query"]:
            self.assertEqual(assert_allowed_url(url), url)
        for url in ["http://pypi.org/pypi/Flask/json",
                    "https://pypi.org.evil.invalid/x",
                    "https://evilpypi.org/x",
                    "https://169.254.169.254/latest/meta-data/",
                    "https://localhost/x",
                    "https://user:pass@pypi.org/x",
                    "https://pypi.org:8443/x",
                    "https://pypi.org/x#frag",
                    "file:///etc/passwd"]:
            with self.subTest(url=url), self.assertRaises(ToolError):
                assert_allowed_url(url)


class FetchTests(unittest.TestCase):
    def test_read_limited(self):
        self.assertEqual(read_limited(io.BytesIO(b"abc"), 3), b"abc")
        with self.assertRaises(ToolError) as caught:
            read_limited(io.BytesIO(b"abcd"), 3)
        self.assertEqual(caught.exception.code, "response_too_large")

    def test_fetch_enforces_size_and_final_url(self):
        class Response(io.BytesIO):
            headers = {}
            def geturl(self):
                return "https://pypi.org/pypi/Flask/json"
            def __enter__(self):
                return self
            def __exit__(self, *args):
                self.close()

        class Opener:
            def __init__(self, body):
                self.body = body
            def open(self, request, timeout=None):
                return Response(self.body)

        self.assertEqual(
            fetch_bytes("https://pypi.org/pypi/Flask/json", timeout=1, max_bytes=4,
                        opener=Opener(b"{}")),
            b"{}",
        )
        with self.assertRaises(ToolError):
            fetch_bytes("https://pypi.org/pypi/Flask/json", timeout=1, max_bytes=4,
                        opener=Opener(b"x" * 100))
        with self.assertRaises(ToolError):
            fetch_bytes("https://example.invalid/x", timeout=1, max_bytes=4, opener=Opener(b"{}"))


class ToolTests(unittest.TestCase):
    def test_run_is_bound_to_the_requested_repo(self):
        runner = ToolRunner(REPO, "requirements.txt", "v2", fetcher=FakeFetcher({}))
        with self.assertRaises(ToolError) as caught:
            runner.execute("fetch_manifest",
                           {"repo": "someone/else", "manifest_path": "requirements.txt"})
        self.assertEqual(caught.exception.code, "outside_requested_repo")

    def test_package_tools_need_the_manifest_first(self):
        runner = ToolRunner(REPO, "requirements.txt", "v2", fetcher=FakeFetcher({}))
        with self.assertRaises(ToolError) as caught:
            runner.execute("lookup_package", {"ecosystem": "PyPI", "name": "Flask"})
        self.assertEqual(caught.exception.code, "manifest_not_fetched")

    def test_package_must_be_in_the_manifest(self):
        runner, _ = runner_with_manifest()
        with self.assertRaises(ToolError) as caught:
            runner.execute("lookup_package", {"ecosystem": "PyPI", "name": "django"})
        self.assertEqual(caught.exception.code, "package_not_in_manifest")
        with self.assertRaises(ToolError) as caught:
            runner.execute("lookup_package", {"ecosystem": "npm", "name": "flask"})
        self.assertEqual(caught.exception.code, "wrong_ecosystem")

    def test_v2_trims_what_v1_carries(self):
        payload = pypi_payload()
        v1, v2 = shape_pypi(payload, "v1"), shape_pypi(payload, "v2")
        self.assertIn("description", v1)
        self.assertNotIn("description", v2)
        self.assertEqual(v1["latest_version"], v2["latest_version"])
        self.assertLess(len(json.dumps(v2)), len(json.dumps(v1)) / 4)
        self.assertLessEqual(len(json.dumps(v1)), 12_000)

    def test_osv_shaping_keeps_ids_and_fixes(self):
        data = {"vulns": [{
            "id": "GHSA-example", "summary": "Something bad.", "details": "x" * 5000,
            "aliases": ["CVE-0000-0000"],
            "affected": [{"ranges": [{"events": [{"introduced": "0"}, {"fixed": "3.0.3"}]}]}],
        }] * 12}
        v2 = shape_osv(data, "PyPI", "Werkzeug", "2.3.8", "v2")
        self.assertEqual(v2["advisory_count"], 12)
        self.assertEqual(v2["advisories"][0]["fixed_in"], ["3.0.3"])
        self.assertNotIn("details", v2["advisories"][0])
        self.assertLessEqual(len(json.dumps(shape_osv(data, "PyPI", "W", "1", "v1"))), 12_000)

    def test_v2_caches_and_v1_does_not(self):
        for harness, expected_fetches in (("v1", 2), ("v2", 1)):
            runner, fetcher = runner_with_manifest(
                harness, {"pypi.org": pypi_payload()})
            args = {"ecosystem": "PyPI", "name": "Flask"}
            first = runner.execute("lookup_package", args)
            second = runner.execute("lookup_package", args)
            self.assertFalse(first.cache_hit)
            self.assertEqual(second.cache_hit, harness == "v2")
            self.assertEqual(sum("pypi.org" in url for url, _ in fetcher.calls), expected_fetches)

    def test_v2_dedupes_a_batch_and_keeps_order(self):
        runner, fetcher = runner_with_manifest("v2", {"pypi.org": pypi_payload()})
        calls = [
            ToolCall("lookup_package", {"ecosystem": "PyPI", "name": "Flask"}, "1"),
            ToolCall("lookup_package", {"ecosystem": "PyPI", "name": "Flask"}, "2"),
        ]
        results = execute_tool_calls(calls, runner, "v2", "test-model")
        self.assertEqual(len(results), 2)
        self.assertEqual(results[0], results[1])
        self.assertEqual(sum("pypi.org" in url for url, _ in fetcher.calls), 1)

    def test_v2_runs_independent_calls_in_parallel(self):
        barrier = threading.Barrier(2)

        def slow(url, body):
            barrier.wait(timeout=5)  # only passes if both calls are in flight
            return json.dumps(pypi_payload()).encode()

        runner, _ = runner_with_manifest("v2", {"pypi.org": slow})
        calls = [
            ToolCall("lookup_package", {"ecosystem": "PyPI", "name": "Flask"}, "1"),
            ToolCall("lookup_package", {"ecosystem": "PyPI", "name": "Werkzeug"}, "2"),
        ]
        results = execute_tool_calls(calls, runner, "v2", "test-model")
        self.assertEqual([r["latest_version"] for r in results], ["3.1.3", "3.1.3"])

    def test_v2_retries_a_transient_failure_once(self):
        attempts = {"n": 0}

        def flaky(url, body):
            attempts["n"] += 1
            if attempts["n"] == 1:
                raise ToolError("http_503", "Upstream answered HTTP 503.")
            return json.dumps(pypi_payload()).encode()

        runner, _ = runner_with_manifest("v2", {"pypi.org": flaky})
        with mock.patch("patchtrace.tools.time.sleep"):
            outcome = runner.execute("lookup_package", {"ecosystem": "PyPI", "name": "Flask"})
        self.assertEqual(outcome.result["latest_version"], "3.1.3")
        self.assertEqual(attempts["n"], 2)

        attempts["n"] = 0
        runner, _ = runner_with_manifest("v1", {"pypi.org": flaky})
        with self.assertRaises(ToolError):
            runner.execute("lookup_package", {"ecosystem": "PyPI", "name": "Flask"})
        self.assertEqual(attempts["n"], 1)

    def test_tool_failure_becomes_a_result_the_model_can_read(self):
        runner, _ = runner_with_manifest("v2")  # no pypi route: 404
        results = execute_tool_calls(
            [ToolCall("lookup_package", {"ecosystem": "PyPI", "name": "Flask"}, "1")],
            runner, "v2", "test-model")
        self.assertEqual(results[0]["error"], "http_404")
        self.assertEqual(runner.failures, 1)

    def test_osv_found_none_found_and_malformed_are_different(self):
        found = shape_osv({"vulns": [{"id": "GHSA-example", "summary": "Bad."}]},
                          "PyPI", "Flask", "2.3.3", "v2")
        self.assertEqual((found["advisory_status"], found["advisory_count"],
                          found["advisories_shown"]), ("found", 1, 1))
        # A successful OSV answer with no matches, in both shapes it uses.
        for data in ({}, {"vulns": []}):
            none = shape_osv(data, "PyPI", "Flask", "2.3.3", "v2")
            self.assertEqual((none["advisory_status"], none["advisory_count"],
                              none["advisories"]), ("none_found", 0, []))
        many = shape_osv(
            {"vulns": [{"id": f"GHSA-{i}", "summary": "s"} for i in range(12)]},
            "PyPI", "Flask", "2.3.3", "v2")
        self.assertEqual((many["advisory_count"], many["advisories_shown"]), (12, 10))
        # Malformed is a failed check, never a count or a zero.
        for data in ({"vulns": "oops"}, {"vulns": {"a": 1}}, {"vulns": [123]},
                     {"vulns": None}):
            with self.subTest(data=data), self.assertRaises(ToolError) as caught:
                shape_osv(data, "PyPI", "Flask", "2.3.3", "v2")
            self.assertEqual(caught.exception.code, "bad_upstream_json")

    def test_osv_timeout_is_not_checked_and_names_the_package(self):
        def timed_out(url, body):
            raise ToolError("timeout", "Upstream did not answer within 15s.")

        runner, _ = runner_with_manifest("v1", {"api.osv.dev": timed_out})
        with mock.patch("patchtrace.tools.time.sleep"):
            results = execute_tool_calls([
                ToolCall("check_advisories",
                         {"ecosystem": "PyPI", "name": "Flask", "version": "2.3.3"}, "1"),
                ToolCall("check_advisories",
                         {"ecosystem": "PyPI", "name": "Werkzeug", "version": "2.3.8"}, "2"),
            ], runner, "v1", "test-model")
        self.assertEqual([r["advisory_status"] for r in results],
                         ["not_checked", "not_checked"])
        self.assertEqual([r["arguments"]["name"] for r in results], ["Flask", "Werkzeug"])
        self.assertTrue(all("advisory_count" not in r for r in results))

    def test_harnesses_share_the_upstream_timeout(self):
        self.assertEqual(TIMEOUTS["v1"], TIMEOUTS["v2"])

    def test_v2_manifest_batch_keeps_request_order(self):
        # Package tools depend on the manifest. A slow manifest in the same
        # batch must not make v2 fail a lookup v1 would have answered.
        def slow_manifest(url, body):
            threading.Event().wait(0.2)
            return REQUIREMENTS.encode()

        for harness in ("v1", "v2"):
            runner = ToolRunner(REPO, "requirements.txt", harness, fetcher=FakeFetcher(
                {"raw.githubusercontent.com": slow_manifest, "pypi.org": pypi_payload()}))
            results = execute_tool_calls([
                ToolCall("fetch_manifest",
                         {"repo": REPO, "manifest_path": "requirements.txt"}, "1"),
                ToolCall("lookup_package", {"ecosystem": "PyPI", "name": "Flask"}, "2"),
            ], runner, harness, "test-model")
            self.assertEqual(results[1]["latest_version"], "3.1.3", harness)

    def test_requested_deduped_and_retries_are_recorded(self):
        runner, _ = runner_with_manifest("v2", {"pypi.org": pypi_payload()})
        calls = [ToolCall("lookup_package", {"ecosystem": "PyPI", "name": "Flask"}, str(i))
                 for i in range(3)]
        execute_tool_calls(calls, runner, "v2", "test-model")
        # The manifest was fetched directly in the fixture, not requested
        # by a model batch, so requested counts this batch only.
        self.assertEqual((runner.tool_calls_requested, runner.tool_calls_deduped), (3, 2))
        self.assertEqual(runner.tool_calls, 2)  # manifest plus one execution

        attempts = {"n": 0}

        def flaky(url, body):
            attempts["n"] += 1
            if attempts["n"] == 1:
                raise ToolError("timeout", "Upstream did not answer within 15s.")
            return json.dumps(pypi_payload()).encode()

        runner, _ = runner_with_manifest("v2", {"pypi.org": flaky})
        with mock.patch("patchtrace.tools.time.sleep"):
            runner.execute("lookup_package", {"ecosystem": "PyPI", "name": "Flask"})
        self.assertEqual(runner.retries, 1)


class ReliabilityTests(unittest.TestCase):
    """Malformed or broken upstreams stay one failed tool call."""

    def test_malformed_registry_data_is_a_tool_error_not_a_crash(self):
        for shape, data in ((shape_pypi, {"info": "oops"}),
                            (shape_pypi, {"info": {"name": "Flask"}}),
                            (shape_npm, {"name": "express"})):
            with self.subTest(data=data), self.assertRaises(ToolError) as caught:
                shape(data, "v2")
            self.assertEqual(caught.exception.code, "bad_upstream_json")
        # Broken optional fields are dropped; broken OSV nesting cannot
        # erase an advisory that OSV really returned.
        self.assertEqual(shape_pypi(
            {"info": {"name": "F", "version": "1", "project_urls": "oops"}}, "v1"
        )["latest_version"], "1")
        self.assertEqual(shape_npm(
            {"name": "x", "version": "1", "dependencies": "oops"}, "v1"
        )["latest_version"], "1")
        found = shape_osv({"vulns": [{"id": "A", "affected": "oops"}]},
                          "PyPI", "F", "1", "v2")
        self.assertEqual((found["advisory_status"], found["advisory_count"]), ("found", 1))

    def test_transport_failures_are_network_errors(self):
        for failure in (ConnectionResetError("reset"), http.client.IncompleteRead(b"{}")):
            class Opener:
                def open(self, request, timeout=None, failure=failure):
                    raise failure
            with self.subTest(failure=type(failure).__name__), \
                    self.assertRaises(ToolError) as caught:
                fetch_bytes("https://pypi.org/x", timeout=1, max_bytes=10, opener=Opener())
            self.assertEqual(caught.exception.code, "network_error")

    def test_advisories_are_bound_to_the_manifest_version(self):
        runner, fetcher = runner_with_manifest("v1", {"api.osv.dev": {}})
        for name, version in (("Flask", "9.9.9"), ("unpinned-thing", "1.0")):
            with self.subTest(name=name), self.assertRaises(ToolError) as caught:
                runner.execute("check_advisories",
                               {"ecosystem": "PyPI", "name": name, "version": version})
            self.assertEqual(caught.exception.code, "version_not_in_manifest")
        self.assertFalse(any("api.osv.dev" in url for url, _ in fetcher.calls))

    def test_partial_summary_says_so_and_leaves_no_temporary(self):
        spec = importlib.util.spec_from_file_location(
            "run_before_after", Path(__file__).resolve().parent.parent
            / "scripts" / "run_before_after.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "runs" / "before-after.json"
            module.write_summary(out, REPO, "requirements.txt", "test-model", {"v1": {}})
            partial = json.loads(out.read_text())
            self.assertFalse(partial["complete"])
            self.assertEqual(list(out.parent.iterdir()), [out])
            module.write_summary(out, REPO, "requirements.txt", "test-model",
                                 {"v1": {}, "v2": {}})
            self.assertTrue(json.loads(out.read_text())["complete"])

    def test_ui_never_calls_a_lost_connection_no_run(self):
        script = (Path(__file__).resolve().parent.parent
                  / "patchtrace" / "static" / "app.js").read_text()
        self.assertIn("outcome unknown", script.lower())
        self.assertNotIn("nothing was run", script)


class GuardTests(unittest.TestCase):
    def test_rate_limiter_window(self):
        now = [100.0]
        limiter = RateLimiter(limit=2, window_seconds=60, clock=lambda: now[0])
        self.assertTrue(limiter.allow("1.2.3.4"))
        self.assertTrue(limiter.allow("1.2.3.4"))
        self.assertFalse(limiter.allow("1.2.3.4"))
        self.assertTrue(limiter.allow("5.6.7.8"))
        now[0] += 61
        self.assertTrue(limiter.allow("1.2.3.4"))

    def test_redaction(self):
        secret = "fixture-secret-value-123456"
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": secret,
                                          "SENTRY_DSN": "https://abc12345@o1.ingest.example/2"}):
            cleaned = redact(f"key={secret} dsn=https://abc12345@o1.ingest.example/2 "
                             "api_key: hunter2hunter2 Authorization: Bearer xyz")
        self.assertNotIn(secret, cleaned)
        self.assertNotIn("abc12345", cleaned)
        self.assertNotIn("hunter2hunter2", cleaned)
        self.assertIn("[redacted]", cleaned)

    def test_settings_never_invent_a_key(self):
        settings = get_settings({})
        self.assertFalse(settings.gemini_configured)
        self.assertFalse(settings.sentry_configured)
        self.assertEqual(settings.model, "gemini-3.5-flash-lite")
        self.assertEqual(get_settings({"PORT": "not-a-port"}).port, 8000)
        self.assertEqual(get_settings({"GEMINI_MODEL": "evil model/x"}).model,
                         "gemini-3.5-flash-lite")


class ServerWithoutKeysTests(unittest.TestCase):
    """The honest boot: page, status, and a 503 instead of a fake run."""

    @classmethod
    def setUpClass(cls):
        cls.env = mock.patch.dict(os.environ, {}, clear=True)
        cls.env.start()
        from patchtrace.server import make_server

        cls.server = make_server(port=0, host="127.0.0.1")
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.env.stop()

    def request(self, path, payload=None, raw=None):
        url = f"http://127.0.0.1:{self.port}{path}"
        data = raw if raw is not None else (json.dumps(payload).encode() if payload else None)
        request = urllib.request.Request(
            url, data=data,
            headers={"Content-Type": "application/json"} if data else {},
            method="POST" if data else "GET")
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, response.read().decode()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read().decode()

    def test_page_and_status(self):
        code, page = self.request("/")
        self.assertEqual(code, 200)
        self.assertIn("Patch", page)
        self.assertIn("not a timeline", page)  # Studio: logical graph, never a timeline
        code, body = self.request("/api/status")
        status = json.loads(body)
        self.assertEqual(code, 200)
        self.assertEqual(status["gemini"]["label"], "not connected")
        self.assertEqual(status["sentry"]["label"], "not connected")
        self.assertNotIn("api_key", body.lower().replace("gemini_api_key", ""))
        self.assertNotIn("dsn\"", body)

    def test_run_without_keys_is_503_and_says_so(self):
        code, body = self.request("/api/run", {
            "repo": REPO, "manifest_path": "requirements.txt", "harness": "v2"})
        self.assertEqual(code, 503)
        self.assertIn("no run was made", json.loads(body)["error"])

    def test_bad_input_and_oversized_body(self):
        code, _ = self.request("/api/run", {
            "repo": "../etc", "manifest_path": "requirements.txt", "harness": "v2"})
        self.assertEqual(code, 400)
        code, _ = self.request("/api/run", raw=b'{"repo": "' + b"x" * 9000 + b'"}')
        self.assertEqual(code, 413)
        code, _ = self.request("/nope")
        self.assertEqual(code, 404)


@unittest.skipUnless(sdk_available("google.genai"), "google-genai not installed")
class AgentLoopTests(unittest.TestCase):
    """The real loop and real SDK types, with a scripted model client."""

    def test_loop_executes_tools_and_returns_the_plan(self):
        from google.genai import types

        from patchtrace.agent import run_agent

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
                                               total_token_count=15),
            )

        script = [
            response([SimpleNamespace(name="fetch_manifest",
                                      args={"repo": REPO, "manifest_path": "requirements.txt"},
                                      id="a")]),
            response([
                SimpleNamespace(name="lookup_package",
                                args={"ecosystem": "PyPI", "name": "Flask"}, id="b"),
                SimpleNamespace(name="lookup_package",
                                args={"ecosystem": "PyPI", "name": "Werkzeug"}, id="c"),
            ]),
            response(text="## Summary\nTwo packages reviewed."),
        ]
        seen = []

        class Models:
            def generate_content(self, *, model, contents, config):
                seen.append((model, len(contents), config))
                return script.pop(0)

        fetcher = FakeFetcher({"raw.githubusercontent.com": REQUIREMENTS.encode(),
                               "pypi.org": pypi_payload()})
        runner = ToolRunner(REPO, "requirements.txt", "v2", fetcher=fetcher)
        with mock.patch.dict(os.environ, {}, clear=True):
            result = run_agent(REPO, "requirements.txt", "v2",
                               client=SimpleNamespace(models=Models()),
                               runner=runner, model="test-model")
        self.assertEqual(result["model_steps"], 3)
        self.assertEqual(result["tool_calls"], 3)
        self.assertEqual(result["tool_calls_requested"], 3)
        self.assertEqual((result["tool_calls_deduped"], result["tool_retries"]), (0, 0))
        self.assertEqual([s["finish_reason"] for s in result["steps"]], ["STOP"] * 3)
        self.assertEqual(result["dependency_count"], 5)
        self.assertIn("Two packages reviewed", result["plan_markdown"])
        # Automatic function calling off, v2 output capped, history grows.
        config = seen[0][2]
        self.assertTrue(config.automatic_function_calling.disable)
        self.assertEqual(config.max_output_tokens, 2400)
        self.assertEqual([count for _, count, _ in seen], [1, 3, 5])
        names = [d.name for d in config.tools[0].function_declarations]
        self.assertEqual(names, ["fetch_manifest", "lookup_package", "check_advisories"])

    def test_step_limit_stops_a_runaway_model(self):
        from google.genai import types

        from patchtrace.agent import AgentError, run_agent

        class Models:
            def generate_content(self, *, model, contents, config):
                call = SimpleNamespace(
                    name="fetch_manifest",
                    args={"repo": REPO, "manifest_path": "requirements.txt"}, id="x")
                return SimpleNamespace(
                    function_calls=[call],
                    candidates=[SimpleNamespace(content=types.Content(
                        role="model",
                        parts=[types.Part.from_function_call(name=call.name, args=call.args)]))],
                    text=None, usage_metadata=None)

        runner = ToolRunner(REPO, "requirements.txt", "v1",
                            fetcher=FakeFetcher({"raw.githubusercontent.com": REQUIREMENTS.encode()}))
        with mock.patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(AgentError) as caught:
                run_agent(REPO, "requirements.txt", "v1",
                          client=SimpleNamespace(models=Models()),
                          runner=runner, model="test-model")
        self.assertEqual(caught.exception.code, "step_limit_reached")


if __name__ == "__main__":
    unittest.main()
