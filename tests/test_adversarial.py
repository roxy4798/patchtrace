"""Adversarial review regressions (2026-12-14, independent review).

A public manifest or upstream can carry secret-shaped strings and very
long text. The integrated response fields must redact and bound them
exactly like the older fields, and token usage must carry every part of
the SDK's own total. No network, no keys.
"""

import json
import unittest
from types import SimpleNamespace

from patchtrace.agent import _execution, _usage
from patchtrace.plan_check import check_plan

SECRET = "token=supersecretvalue123"
LONG = "x" * 5000


def runner(deps, facts=None, skipped=None):
    return SimpleNamespace(
        manifest={"ecosystem": "npm", "total_found": len(deps),
                  "truncated": False, "skipped": skipped or [],
                  "dependencies": deps},
        facts=facts or {"lookups": {}, "advisories": {}, "sources": []})


class ExecutionTextTests(unittest.TestCase):
    def test_manifest_and_upstream_text_redacted_and_bounded(self):
        dep = {"name": "aaa", "declared": SECRET + " " + LONG,
               "check_version": "1.0.0", "pinned": True,
               "group": "dependencies"}
        facts = {
            "lookups": {"aaa": {"latest_version": "9" * 5000,
                                "source": "registry.npmjs.org"}},
            "advisories": {"aaa": {
                "status": "found", "count": 1, "shown": 1,
                "version_checked": "1.0.0",
                "advisories": [{"id": "GHSA-1",
                                "summary": "see " + SECRET + LONG,
                                "fixed_in": ["2.0.0"]}]}},
            "sources": ["registry.npmjs.org"],
        }
        out = _execution(runner([dep], facts,
                                skipped=["non-registry " + SECRET]), [])
        blob = json.dumps(out)
        self.assertNotIn("supersecretvalue123", blob)
        self.assertLess(len(blob), 3000)
        d = out["dependencies"][0]
        self.assertLessEqual(len(d["declared"]), 200)
        self.assertLessEqual(len(d["latest_version"]), 64)
        self.assertLessEqual(len(d["advisories"][0]["summary"]), 300)
        self.assertEqual(d["advisory_status"], "found")

    def test_huge_package_name_bounded(self):
        dep = {"name": LONG, "declared": "1.0.0", "check_version": "1.0.0",
               "pinned": True, "group": "dependencies"}
        out = _execution(runner([dep]), [])
        self.assertLessEqual(len(out["dependencies"][0]["name"]), 214)

    def test_npm_similar_names_keep_their_own_facts(self):
        deps = [{"name": n, "declared": "1.0.0", "check_version": "1.0.0",
                 "pinned": True, "group": "dependencies"}
                for n in ("foo.bar", "foo-bar")]
        facts = {"lookups": {"foo-bar": {"latest_version": "2.0.0",
                                         "source": "registry.npmjs.org"}},
                 "advisories": {}, "sources": []}
        out = _execution(runner(deps, facts), [])
        self.assertIsNone(out["dependencies"][0]["latest_version"])
        self.assertEqual(out["dependencies"][1]["latest_version"], "2.0.0")


class PlanCheckTextTests(unittest.TestCase):
    def test_warnings_and_failures_redacted(self):
        facts = {"ecosystem": "npm",
                 "dependencies": [{"name": SECRET, "declared": "1.0.0",
                                   "check_version": "1.0.0"}],
                 "lookups": {}, "advisories": {}, "sources": [],
                 "failures": [{"tool": "lookup_package", "code": "timeout",
                               "name": SECRET + LONG}]}
        blob = json.dumps(check_plan("nothing here", facts))
        self.assertNotIn("supersecretvalue123", blob)
        self.assertLess(len(blob), 3000)


class UsageTests(unittest.TestCase):
    def test_tool_use_tokens_carried(self):
        response = SimpleNamespace(usage_metadata=SimpleNamespace(
            prompt_token_count=100, candidates_token_count=10,
            thoughts_token_count=50, tool_use_prompt_token_count=7,
            cached_content_token_count=None, total_token_count=167))
        self.assertEqual(_usage(response)["tool_use_prompt_token_count"], 7)


if __name__ == "__main__":
    unittest.main()
