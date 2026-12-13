#!/usr/bin/env python3
"""Run the same review twice: v1 first, then v2. Nothing else.

    export GEMINI_API_KEY=...
    export SENTRY_DSN=...
    python scripts/run_before_after.py

Quota is the reason this script is boring. One task, two runs, no loop,
no warm-up, no retries of a whole run. If a run fails it stops and says so,
because a quiet second attempt would make the traces a story we chose
rather than a record of what happened. What already finished is still
written to the summary, with the failure beside it.

This is not the locked experiment route in docs/EXPERIMENT-PROTOCOL.md:
that runs v1 alone, confirms its trace, then runs v2 alone. This script
runs both back to back with no pause to confirm anything.

Default task, verified live on 2026-12-13 by fetching the raw manifest
through PatchTrace's own tool:
``RecursiveDeveloper/python_securitychecker_api-lab``, ``app/requirements.txt``
-- eight pinned Python dependencies, none truncated, several well behind
current. Override with --repo and --manifest.

The local summary holds only what this process measured or counted, plus
the token counts Gemini reported in its own responses. The numbers worth
publishing -- span timing, model latency, token usage per call -- should
be read back from Sentry, where ``app.harness`` separates the two runs.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from patchtrace import tracing  # noqa: E402
from patchtrace.agent import AgentError, NotConfigured, run_agent  # noqa: E402
from patchtrace.config import get_settings, sdk_available  # noqa: E402
from patchtrace.security import (  # noqa: E402
    ValidationError,
    redact,
    validate_manifest_path,
    validate_repo,
)

DEFAULT_REPO = "RecursiveDeveloper/python_securitychecker_api-lab"
DEFAULT_MANIFEST = "app/requirements.txt"


def preflight() -> list[str]:
    settings = get_settings()
    problems = []
    if not settings.gemini_configured:
        problems.append("GEMINI_API_KEY is not set")
    if not settings.sentry_configured:
        problems.append("SENTRY_DSN is not set (a before/after without traces proves nothing)")
    if not sdk_available("google.genai"):
        problems.append("google-genai is not installed (pip install -r requirements.txt)")
    if not sdk_available("sentry_sdk"):
        problems.append("sentry-sdk is not installed (pip install -r requirements.txt)")
    return problems


def write_summary(out: Path, repo: str, manifest: str, model: str,
                  results: dict, failure: dict | None = None) -> None:
    summary = {
        "task": {"repo": repo, "manifest_path": manifest, "model": model},
        "finished_at_utc": datetime.now(timezone.utc).isoformat(),
        "note": (
            "Local counts and wall time only, plus token counts Gemini reported "
            "per response. Read span timing and per-call token usage from Sentry "
            "(invoke_agent PatchTrace, split by app.harness) before publishing "
            "any number."
        ),
        "runs": results,
        "failure": failure,
        # Written after each finished run, so say plainly whether this
        # file is the whole pair or only what survived an interruption.
        "complete": failure is None and set(results) == {"v1", "v2"},
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    temporary = out.with_name(f"{out.name}.{os.getpid()}.tmp")
    temporary.write_text(redact(json.dumps(summary, indent=2, ensure_ascii=False)),
                         encoding="utf-8")
    os.replace(temporary, out)  # never leave a half-written summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", default=DEFAULT_REPO)
    parser.add_argument("--manifest", default=DEFAULT_MANIFEST)
    parser.add_argument(
        "--out",
        default="runs/before-after.json",
        help="where to write the local summary (default: runs/before-after.json)",
    )
    args = parser.parse_args()

    try:
        repo = validate_repo(args.repo)
        manifest = validate_manifest_path(args.manifest)
    except ValidationError as exc:
        print(f"Refusing to run: {exc}", file=sys.stderr)
        return 2

    problems = preflight()
    if problems:
        print("Not running. Missing pieces:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        print("No model call was made and nothing was simulated.", file=sys.stderr)
        return 2

    settings = get_settings()
    print(f"Task:  {repo}  {manifest}")
    print(f"Model: {settings.model}")
    print("Runs:  v1, then v2. Same prompt, same tools, same task.")

    results = {}
    out = Path(args.out)
    for harness in ("v1", "v2"):
        print(f"\n--- {harness} ---")
        try:
            # No session id: this is a command line, not a conversation.
            # The model is passed, not re-read, so both runs name one model.
            result = run_agent(repo, manifest, harness, session_id=None,
                               model=settings.model)
        except (NotConfigured, AgentError) as exc:
            print(f"{harness} did not finish: {redact(str(exc))}", file=sys.stderr)
            print("Stopping here rather than re-rolling the run.", file=sys.stderr)
            tracing.flush()
            # A finished v1 cost real quota; a failed v2 must not erase it.
            write_summary(out, repo, manifest, settings.model, results,
                          failure={"harness": harness,
                                   "code": getattr(exc, "code", "not_configured"),
                                   "message": redact(str(exc))})
            print(f"Partial local summary: {out}", file=sys.stderr)
            return 1
        results[harness] = result
        # Save before anything else can go wrong: a killed or crashed
        # second run used to discard a finished first run entirely.
        write_summary(out, repo, manifest, settings.model, results)
        tracing.flush(timeout=10.0)
        print(
            f"dependencies {result['dependency_count']} · model steps "
            f"{result['model_steps']} · tool calls requested "
            f"{result['tool_calls_requested']} · executed {result['tool_calls']} · "
            f"deduped {result['tool_calls_deduped']} · failures "
            f"{result['tool_failures']} · cache hits {result['tool_cache_hits']} · "
            f"retries {result['tool_retries']} · wall {result['wall_seconds']}s"
        )

    write_summary(out, repo, manifest, settings.model, results)
    print(f"\nLocal summary: {out}")
    print("Now open Sentry > Explore > Traces and compare app.harness=v1 with v2.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
