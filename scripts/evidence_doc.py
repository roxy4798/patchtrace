#!/usr/bin/env python3
"""Turn saved run responses into an evidence document, without retyping.

    python scripts/evidence_doc.py runs/v1-response.json runs/v2-response.json

Every number in the output is read from the JSON files named on the
command line, and each file's SHA-256 is printed beside it, so the
document can be checked against the exact bytes it came from. Fields an
older response does not have (provenance, plan check, trace id) are
written as "not in this response", never filled in from memory.

What this cannot do: read Sentry. That needs a Sentry API token, a new
credential this project deliberately does not hold, so span timing and
dashboard numbers stay a human reading. The response now carries
``sentry_trace_id`` when Sentry was connected, which is the part that
used to be matched by timestamp.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

MISSING = "not in this response"


def _get(data: dict, *keys):
    for key in keys:
        if not isinstance(data, dict) or data.get(key) is None:
            return MISSING
        data = data[key]
    return data


def render(path: Path) -> str:
    raw = path.read_bytes()
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"{path}: response is not a JSON object")
    lines = [
        f"## {path.name}",
        "",
        f"- SHA-256 of this file: `{hashlib.sha256(raw).hexdigest()}`",
        f"- Run: `{_get(data, 'run_id')}`, harness {_get(data, 'harness')}, "
        f"model `{_get(data, 'model')}`",
        f"- Task: `{_get(data, 'repo')}`, manifest `{_get(data, 'manifest_path')}`",
        f"- Started {_get(data, 'started_at')}, completed {_get(data, 'completed_at')}, "
        f"wall {_get(data, 'wall_seconds')}s",
        f"- Dependencies {_get(data, 'dependency_count')}; tool calls requested "
        f"{_get(data, 'tool_calls_requested')}, executed {_get(data, 'tool_calls')}, "
        f"deduped {_get(data, 'tool_calls_deduped')}, failures "
        f"{_get(data, 'tool_failures')}, cache hits {_get(data, 'tool_cache_hits')}, "
        f"retries {_get(data, 'tool_retries')}",
        f"- Sentry trace id: `{_get(data, 'sentry_trace_id')}`",
        f"- Manifest commit: `{_get(data, 'manifest_provenance', 'commit_sha')}` "
        f"(pinned: {_get(data, 'manifest_provenance', 'pinned')}), content SHA-256 "
        f"`{_get(data, 'manifest_provenance', 'manifest_sha256')}`, "
        f"fetched {_get(data, 'manifest_provenance', 'fetched_at')}",
        f"- Plan check warnings: {_get(data, 'plan_check', 'warning_count')}",
    ]
    for warning in (data.get("plan_check") or {}).get("warnings") or []:
        lines.append(f"  - {warning.get('code')}: {warning.get('detail')}")
    lines += ["", "| Step | Prompt | Candidates | Cached | Total | Finish | Tools |",
              "| ---: | ---: | ---: | ---: | ---: | --- | --- |"]
    totals = {"prompt_token_count": 0, "candidates_token_count": 0, "total_token_count": 0}
    for step in data.get("steps") or []:
        usage = step.get("usage") or {}
        for key in totals:
            if isinstance(usage.get(key), int):
                totals[key] += usage[key]
        lines.append(
            f"| {step.get('step')} | {usage.get('prompt_token_count', MISSING)} "
            f"| {usage.get('candidates_token_count', MISSING)} "
            f"| {usage.get('cached_content_token_count', 0)} "
            f"| {usage.get('total_token_count', MISSING)} "
            f"| {step.get('finish_reason')} "
            f"| {', '.join(step.get('tools') or []) or 'none'} |")
    lines += ["",
              f"Token sums of the steps above: prompt {totals['prompt_token_count']}, "
              f"candidates {totals['candidates_token_count']}, "
              f"total {totals['total_token_count']}.",
              "",
              "Response side only. Span timing, span cost and dashboard numbers "
              "must be read from Sentry and are not generated here.", ""]
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__.splitlines()[2].strip(), file=sys.stderr)
        return 2
    print("# PatchTrace run evidence, generated from saved responses\n")
    for name in argv:
        print(render(Path(name)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
