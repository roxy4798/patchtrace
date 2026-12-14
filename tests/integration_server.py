"""Test-only scripted server: the real server, agent loop and tools, with
a scripted model client and a local stub fetcher injected in this test
process. There is no environment flag or production code path for this:
app.py can never reach it, no Gemini quota is spent, and no network
leaves the machine. Used by tests/test_integration.py and the browser
suite, which label every result scripted.

The stub world: example/project, four dependencies — Flask with two OSV
advisories (one summary carries an XSS payload on purpose), click with
none found, gunicorn already latest so OSV is not called, and broken-pkg
whose registry lookup 404s. The plan also carries an XSS payload and one
unsupported claim, so escaping and the plan check have something real to
catch.
"""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from patchtrace import server as server_module  # noqa: E402
from patchtrace.agent import run_agent  # noqa: E402
from patchtrace.security import RateLimiter, ToolError  # noqa: E402
from patchtrace.tools import ToolRunner  # noqa: E402

REPO = "example/project"
COMMIT = "1234567890abcdef1234567890abcdef12345678"
MANIFEST = "Flask==2.0.0\nclick==8.1.8\ngunicorn==22.0.0\nbroken-pkg==1.0.0\n"
XSS = '<script>window.__xss=1</script><img src=x onerror="window.__xss=2">'
LATEST = {"Flask": "3.1.0", "click": "8.5.1", "gunicorn": "22.0.0"}
RUNS = {"count": 0}


def stub_fetcher(url, *, timeout, max_bytes, json_body=None, accept="application/json"):
    if "api.github.com" in url:
        return COMMIT.encode()
    if "raw.githubusercontent.com" in url:
        return MANIFEST.encode()
    if "pypi.org" in url:
        for name, version in LATEST.items():
            if f"/{name}/" in url:
                return json.dumps({"info": {"name": name, "version": version,
                                            "summary": "stub"}}).encode()
        raise ToolError("http_404", "Upstream answered HTTP 404.")
    if "api.osv.dev" in url:
        if (json_body or {}).get("package", {}).get("name") == "Flask":
            return json.dumps({"vulns": [
                {"id": "GHSA-test-1", "summary": "Stub advisory one " + XSS,
                 "affected": [{"ranges": [{"events": [{"fixed": "2.2.5"}]}]}]},
                {"id": "GHSA-test-2", "summary": "Stub advisory two",
                 "affected": [{"ranges": [{"events": [{"fixed": "3.1.0"}]}]}]},
            ]}).encode()
        return b"{}"  # OSV: none found for that exact version
    raise ToolError("http_404", "Stub has no such host.")


def scripted_client(delay=0.0, gate=None):
    from google.genai import types

    def response(calls=None, text=None, tokens=(100, 20)):
        parts = [types.Part.from_text(text=text)] if text else [
            types.Part.from_function_call(name=c.name, args=c.args) for c in calls]
        return SimpleNamespace(
            function_calls=calls,
            candidates=[SimpleNamespace(
                content=types.Content(role="model", parts=parts),
                finish_reason=types.FinishReason.STOP)],
            text=text,
            usage_metadata=SimpleNamespace(
                prompt_token_count=tokens[0], candidates_token_count=tokens[1],
                total_token_count=tokens[0] + tokens[1]))

    call = lambda tool, **args: SimpleNamespace(name=tool, args=args, id=tool + str(len(args)))  # noqa: E731
    plan = (
        "## Summary\nFour dependencies reviewed. " + XSS + "\n"
        "## Upgrade order\n"
        "| Package | Declared | Latest | Advisories | Suggested step |\n"
        "|---|---|---|---|---|\n"
        "| Flask | 2.0.0 | 3.1.0 | 2 GHSA-test-1 | move to 3.1.0 for the latest features |\n"
        "| click | 8.1.8 | 8.5.1 | none found in OSV | move to 8.5.1 |\n"
        "| gunicorn | 22.0.0 | 22.0.0 | not checked | stay |\n"
        "| broken-pkg | 1.0.0 | not checked | not checked | check by hand |\n"
        "## Risks and unknowns\nNo lockfile was read, no tests were run.\n"
        "## Sources\nraw.githubusercontent.com pypi.org api.osv.dev\n")
    script = [
        response([call("fetch_manifest", repo=REPO, manifest_path="requirements.txt")],
                 tokens=(839, 38)),
        response([call("lookup_package", ecosystem="PyPI", name=n)
                  for n in ("Flask", "click", "gunicorn", "broken-pkg")],
                 tokens=(1273, 203)),
        response([call("check_advisories", ecosystem="PyPI", name="Flask", version="2.0.0"),
                  call("check_advisories", ecosystem="PyPI", name="click", version="8.1.8")],
                 tokens=(2018, 109)),
        response(text=plan, tokens=(3100, 466)),
    ]
    first = [True]

    class Models:
        def generate_content(self, *, model, contents, config):
            if first[0]:
                first[0] = False
                if gate is not None:
                    gate.wait(15)
                if delay:
                    time.sleep(delay)
            return script.pop(0)

    return SimpleNamespace(models=Models())


def install(delay=0.0, gate=None):
    """Point the real server at the scripted agent, in this process only."""
    os.environ["GEMINI_API_KEY"] = "test-only-dummy-not-a-real-key"
    os.environ.pop("SENTRY_DSN", None)
    server_module.GUARD = server_module.RunGuard()
    server_module.LIMITER = RateLimiter(limit=6, window_seconds=600.0)
    server_module.GLOBAL_LIMITER = RateLimiter(limit=12, window_seconds=3600.0)
    RUNS["count"] = 0

    def scripted_run_agent(repo, manifest_path, harness, session_id=None, *, run_id=None):
        RUNS["count"] += 1
        return run_agent(repo, manifest_path, harness, session_id=session_id,
                         run_id=run_id, client=scripted_client(delay, gate),
                         runner=ToolRunner(repo, manifest_path, harness,
                                           fetcher=stub_fetcher),
                         model="scripted-test-model")

    server_module.run_agent = scripted_run_agent
    return server_module


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    delay = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
    module = install(delay=delay)
    httpd = module.make_server(port=port, host="127.0.0.1")
    print(f"scripted test server on {httpd.server_address[1]}", flush=True)
    httpd.serve_forever()
