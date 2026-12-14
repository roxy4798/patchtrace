"""Remediation tests, 2026-12-14. Deterministic, no network, no keys.

Covers what the final audit found unbounded or manual: the model timeout,
the whole-run deadline, the tool call ceiling, a dripping upstream,
manifest provenance with and without a commit, the plan check against a
run's own tool facts, the deployment commit on the status endpoint, the
evidence generator, and a clean SIGTERM stop.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from patchtrace import server  # noqa: E402
from patchtrace.config import deployment_commit, sdk_available  # noqa: E402
from patchtrace.plan_check import check_plan  # noqa: E402
from patchtrace.security import ToolError, assert_allowed_url, read_limited  # noqa: E402
from patchtrace.tools import ToolRunner  # noqa: E402

REPO = "example/project"
MANIFEST = b"Flask==2.3.3\nclick==8.1.8\n"
SHA = "1d2b551d9b9862cac2fe893917c1ec6bf98d8a8d"


class Fetcher:
    """Answers by URL fragment and remembers every call with its timeout."""

    def __init__(self, routes):
        self.routes, self.calls = routes, []

    def __call__(self, url, *, timeout, max_bytes, json_body=None, accept="application/json"):
        self.calls.append((url, timeout, accept))
        for fragment, answer in self.routes.items():
            if fragment in url:
                if isinstance(answer, Exception):
                    raise answer
                return answer if isinstance(answer, bytes) else json.dumps(answer).encode()
        raise ToolError("http_404", "Upstream answered HTTP 404.")


def fetched_runner(routes=None, harness="v2"):
    base = {"api.github.com": SHA.encode(), "raw.githubusercontent.com": MANIFEST}
    base.update(routes or {})
    fetcher = Fetcher(base)
    runner = ToolRunner(REPO, "requirements.txt", harness, fetcher=fetcher)
    runner.execute("fetch_manifest", {"repo": REPO, "manifest_path": "requirements.txt"})
    return runner, fetcher


class BoundedFetchTests(unittest.TestCase):
    def test_a_dripping_body_cannot_outlive_its_deadline(self):
        now = [0.0]

        class Drip:
            def read(self, _n):
                now[0] += 4.0  # each chunk just inside a socket timeout
                return b"x"

        with self.assertRaises(ToolError) as caught:
            read_limited(Drip(), 1024, deadline=10.0, clock=lambda: now[0])
        self.assertEqual(caught.exception.code, "timeout")

    def test_read_limited_still_reads_and_caps(self):
        self.assertEqual(read_limited(io.BytesIO(b"abc"), 3, deadline=9e9), b"abc")
        with self.assertRaises(ToolError):
            read_limited(io.BytesIO(b"x" * 200_000), 1000, deadline=9e9)

    def test_fetch_timeout_shrinks_to_the_run_deadline(self):
        runner, fetcher = fetched_runner({"pypi.org": {
            "info": {"name": "Flask", "version": "3.1.3"}}})
        runner.deadline = time.monotonic() + 2.0
        runner.execute("lookup_package", {"ecosystem": "PyPI", "name": "Flask"})
        self.assertLessEqual(fetcher.calls[-1][1], 2.0)
        runner.deadline = time.monotonic() - 1
        with self.assertRaises(ToolError) as caught:
            runner.execute("lookup_package", {"ecosystem": "PyPI", "name": "click"})
        self.assertEqual(caught.exception.code, "run_deadline")


class ProvenanceTests(unittest.TestCase):
    def test_head_is_resolved_and_the_manifest_read_at_that_commit(self):
        runner, fetcher = fetched_runner()
        self.assertIn(f"/repos/{REPO}/commits/HEAD", fetcher.calls[0][0])
        self.assertEqual(fetcher.calls[0][2], "application/vnd.github.sha")
        self.assertIn(f"/{SHA}/requirements.txt", fetcher.calls[1][0])
        self.assertEqual(runner.provenance["commit_sha"], SHA)
        self.assertTrue(runner.provenance["pinned"])
        self.assertEqual(runner.provenance["manifest_sha256"],
                         hashlib.sha256(MANIFEST).hexdigest())
        self.assertEqual(runner.provenance["manifest_bytes"], len(MANIFEST))

    def test_a_failed_or_odd_resolve_falls_back_to_head_and_says_so(self):
        for answer in (ToolError("http_403", "rate limited"), b"not-a-sha\n",
                       b"../../etc/passwd", b"\xff\xfe"):
            with self.subTest(answer=answer):
                runner, fetcher = fetched_runner({"api.github.com": answer})
                self.assertIn("/HEAD/requirements.txt", fetcher.calls[1][0])
                self.assertIsNone(runner.provenance["commit_sha"])
                self.assertFalse(runner.provenance["pinned"])
                self.assertEqual(runner.provenance["manifest_sha256"],
                                 hashlib.sha256(MANIFEST).hexdigest())
                self.assertEqual(runner.dependency_count, 2)  # the run still works

    def test_github_api_is_allowlisted_under_the_same_rules(self):
        assert_allowed_url("https://api.github.com/repos/a/b/commits/HEAD")
        for bad in ("http://api.github.com/x", "https://u:p@api.github.com/x",
                    "https://api.github.com:8443/x", "https://api.github.com.evil/x"):
            with self.subTest(bad=bad), self.assertRaises(ToolError):
                assert_allowed_url(bad)


FACTS = {
    "ecosystem": "PyPI",
    "dependencies": [
        {"name": "Flask", "declared": "==2.3.3", "check_version": "2.3.3"},
        {"name": "click", "declared": "==8.1.8", "check_version": "8.1.8"},
        {"name": "gunicorn", "declared": "==27.0.1", "check_version": "27.0.1"},
    ],
    "lookups": {"Flask": {"latest_version": "3.1.3", "source": "pypi.org"},
                "click": {"latest_version": "8.5.1", "source": "pypi.org"},
                "gunicorn": {"latest_version": "27.0.1", "source": "pypi.org"}},
    "advisories": {
        "Flask": {"status": "found", "count": 2, "version_checked": "2.3.3",
                  "ids_shown": ["GHSA-68rp-wp8r-4726", "PYSEC-2026-2151"],
                  "fixed_in": ["3.1.3"]},
        "click": {"status": "none_found", "count": 0, "version_checked": "8.1.8",
                  "ids_shown": [], "fixed_in": []},
    },
    "sources": ["raw.githubusercontent.com", "pypi.org", "api.osv.dev"],
    "failures": [],
}

GOOD = """## Upgrade order
| Flask | ==2.3.3 | ==3.1.3 | GHSA-68rp-wp8r-4726, PYSEC-2026-2151 | Upgrade. |
| click | ==8.1.8 | ==8.5.1 | none found in OSV | Upgrade. |
| gunicorn | ==27.0.1 | ==27.0.1 | not checked | None. |
## Risks and unknowns
No lockfile was read, no test run, no changelog reading.
## Sources
raw.githubusercontent.com, pypi.org, api.osv.dev
"""


class PlanCheckTests(unittest.TestCase):
    def codes(self, plan):
        return [w["code"] for w in check_plan(plan, FACTS)["warnings"]]

    def test_a_faithful_plan_has_no_warnings(self):
        self.assertEqual(check_plan(GOOD, FACTS)["warning_count"], 0)

    def test_the_real_failure_shapes_are_caught(self):
        plan = GOOD.replace("none found in OSV | Upgrade.",
                            "none found in OSV | Upgrade to catch up with "
                            "latest features and bug fixes.") \
                   .replace("No lockfile was read,",
                            "No lockfile was present in the repository.") \
                   .replace("raw.githubusercontent.com, ", "")
        self.assertEqual(sorted(self.codes(plan)),
                         ["source_missing", "unsupported_claim", "unsupported_claim"])

    def test_invented_version_dropped_id_missing_package_and_safe(self):
        plan = GOOD.replace("==3.1.3 | GHSA-68rp-wp8r-4726, PYSEC-2026-2151",
                            "==3.9.9 | GHSA-68rp-wp8r-4726") \
                   .replace("none found in OSV", "safe") \
                   .replace("| gunicorn | ==27.0.1 | ==27.0.1 | not checked | None. |\n", "")
        codes = self.codes(plan)
        for code in ("version_not_from_tools", "advisory_id_missing",
                     "dependency_missing", "safe_not_supported",
                     "latest_version_missing"):
            self.assertIn(code, codes)

    def test_a_package_does_not_claim_a_longer_names_row(self):
        facts = json.loads(json.dumps(FACTS))
        facts["dependencies"].append(
            {"name": "Flask-Cors", "declared": "==6.0.5", "check_version": "6.0.5"})
        facts["lookups"]["Flask-Cors"] = {"latest_version": "6.0.5", "source": "pypi.org"}
        plan = GOOD.replace("## Risks", "| Flask-Cors | ==6.0.5 | ==6.0.5 | "
                                        "not checked | None. |\n## Risks")
        self.assertEqual(check_plan(plan, facts)["warning_count"], 0)

    def test_facts_come_from_real_tool_results(self):
        runner, _ = fetched_runner({
            "pypi.org": {"info": {"name": "Flask", "version": "3.1.3"}},
            "api.osv.dev": {"vulns": [{"id": "GHSA-x", "affected": [
                {"ranges": [{"events": [{"fixed": "3.1.3"}]}]}]}]},
        })
        runner.execute("lookup_package", {"ecosystem": "PyPI", "name": "Flask"})
        runner.execute("check_advisories",
                       {"ecosystem": "PyPI", "name": "Flask", "version": "2.3.3"})
        self.assertEqual([d["name"] for d in runner.facts["dependencies"]],
                         ["Flask", "click"])
        self.assertEqual(runner.facts["advisories"]["Flask"]["ids_shown"], ["GHSA-x"])
        self.assertEqual(runner.facts["sources"],
                         ["raw.githubusercontent.com", "pypi.org", "api.osv.dev"])


class DeploymentTests(unittest.TestCase):
    def test_only_a_plain_sha_is_reported(self):
        self.assertEqual(deployment_commit({"RAILWAY_GIT_COMMIT_SHA": SHA.upper()}), SHA)
        for env in ({}, {"RAILWAY_GIT_COMMIT_SHA": "main"},
                    {"RAILWAY_GIT_COMMIT_SHA": SHA + "; rm -rf"},
                    {"RAILWAY_GIT_COMMIT_SHA": ""}):
            self.assertIsNone(deployment_commit(env))

    def test_status_names_the_commit_or_null(self):
        with mock.patch.dict(os.environ, {"RAILWAY_GIT_COMMIT_SHA": SHA}, clear=True):
            self.assertEqual(server.status_payload()["deployment"],
                             {"commit_sha": SHA, "source": "RAILWAY_GIT_COMMIT_SHA"})
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(server.status_payload()["deployment"],
                             {"commit_sha": None, "source": None})


@unittest.skipUnless(sdk_available("google.genai"), "google-genai not installed")
class BoundedRunTests(unittest.TestCase):
    """The real loop, a scripted model, stubbed network."""

    def client(self, script, seen=None):
        from google.genai import types

        def response(calls=None, text=None):
            parts = [types.Part.from_text(text=text)] if text else [
                types.Part.from_function_call(name=c.name, args=c.args) for c in calls]
            return SimpleNamespace(
                function_calls=calls, text=text,
                candidates=[SimpleNamespace(
                    content=types.Content(role="model", parts=parts),
                    finish_reason=types.FinishReason.STOP)],
                usage_metadata=SimpleNamespace(prompt_token_count=10,
                                               candidates_token_count=5,
                                               total_token_count=15))
        self.response = response
        steps = list(script)

        class Models:
            def generate_content(_self, *, model, contents, config):
                if seen is not None:
                    seen.append(config.http_options.timeout)
                step = steps.pop(0)
                return step() if callable(step) else step

        return SimpleNamespace(models=Models())

    def call(self, name="fetch_manifest", **args):
        args = args or {"repo": REPO, "manifest_path": "requirements.txt"}
        return SimpleNamespace(name=name, args=args, id="x")

    def run_it(self, client, runner=None, **kwargs):
        from patchtrace.agent import run_agent
        runner = runner or ToolRunner(REPO, "requirements.txt", "v2", fetcher=Fetcher(
            {"api.github.com": SHA.encode(), "raw.githubusercontent.com": MANIFEST}))
        with mock.patch.dict(os.environ, {}, clear=True):
            return run_agent(REPO, "requirements.txt", "v2", client=client,
                             runner=runner, model="test-model", **kwargs)

    def test_every_model_call_carries_a_timeout(self):
        seen = []
        client = self.client([], seen)
        client = self.client([self.response([self.call()]),
                              self.response(text="## Summary\nFlask and click.")], seen)
        result = self.run_it(client)
        self.assertEqual(len(seen), 2)
        self.assertTrue(all(0 < t <= 60_000 for t in seen), seen)
        self.assertEqual(result["manifest_provenance"]["commit_sha"], SHA)
        self.assertIsNone(result["sentry_trace_id"])  # no Sentry, never invented
        self.assertIn("warning_count", result["plan_check"])

    def test_the_deadline_stops_a_run_and_frees_nothing_silently(self):
        from patchtrace.agent import AgentError
        client = self.client([])
        slow = lambda: (time.sleep(0.15), self.response([self.call()]))[1]  # noqa: E731
        client = self.client([slow])
        with self.assertRaises(AgentError) as caught:
            self.run_it(client, deadline_seconds=0.05)
        self.assertEqual(caught.exception.code, "run_deadline")

    def test_an_unbounded_batch_is_refused_before_it_runs(self):
        from patchtrace.agent import AgentError
        client = self.client([])
        client = self.client([self.response([self.call()] * 41)])
        runner = ToolRunner(REPO, "requirements.txt", "v2", fetcher=Fetcher({}))
        with self.assertRaises(AgentError) as caught:
            self.run_it(client, runner=runner)
        self.assertEqual(caught.exception.code, "tool_call_limit_reached")
        self.assertEqual((runner.tool_calls_requested, runner.tool_calls), (41, 0))


class EvidenceDocTests(unittest.TestCase):
    def test_numbers_come_from_the_file_and_gaps_stay_gaps(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        import evidence_doc
        data = {"run_id": "abc", "harness": "v1", "model": "m", "repo": REPO,
                "manifest_path": "requirements.txt", "wall_seconds": 7.646,
                "dependency_count": 8, "tool_calls_requested": 12, "tool_calls": 12,
                "steps": [{"step": 1, "finish_reason": "STOP", "tools": ["fetch_manifest"],
                           "usage": {"prompt_token_count": 839,
                                     "candidates_token_count": 38,
                                     "total_token_count": 877}}]}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "v1.json"
            path.write_text(json.dumps(data))
            out = evidence_doc.render(path)
            self.assertIn(hashlib.sha256(path.read_bytes()).hexdigest(), out)
        self.assertIn("| 1 | 839 | 38 | 0 | 877 | STOP | fetch_manifest |", out)
        self.assertIn("Sentry trace id: `not in this response`", out)
        self.assertIn("must be read from Sentry", out)


class SigtermTests(unittest.TestCase):
    def test_sigterm_stops_the_server_cleanly(self):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        env = {"PATH": os.environ["PATH"], "PORT": str(port)}
        proc = subprocess.Popen([sys.executable, "app.py"], cwd=ROOT, env=env,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        try:
            for _ in range(100):
                try:
                    with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                        break
                except OSError:
                    time.sleep(0.05)
            proc.send_signal(signal.SIGTERM)
            self.assertEqual(proc.wait(timeout=10), 0)
        finally:
            if proc.poll() is None:
                proc.kill()
            proc.stdout.close()


if __name__ == "__main__":
    unittest.main()
