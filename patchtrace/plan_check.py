"""Check a finished plan against the tool facts of its own run.

Plain deterministic string checks, no second model and no network. The
facts come from ``ToolRunner.facts``: what the manifest declared, what the
registry answered, what OSV answered, and which hosts were actually used.

What this can do: notice a dependency that vanished from the plan, a
version on a package's line that no tool returned, an advisory id the tool
showed but the plan dropped, a source host left out, and a few claim
shapes no tool here can support (changelog contents, a lockfile verdict
about the whole repository, "safe" for a package OSV never cleared).

What this cannot do: prove a plan right. Warnings are places to look, in
the plan's own words where possible. Nothing is rewritten, removed or
corrected here, because a checker that quietly edits the evidence would
be worse than the mistake it found.
"""

from __future__ import annotations

import re

from .security import normalize_name, redact

_VERSION_TOKEN = re.compile(r"\b\d+\.\d+(?:\.\d+)*(?:[.!+_-][A-Za-z0-9]+)?\b")

# Claim shapes, kept narrow on purpose. The prompt requires the plan to say
# no changelog was read, so "changelog" alone must never warn; only a
# positive claim about what a release contains does.
_UNSUPPORTED = (
    (re.compile(r"(?i)\b(?:latest|new)\s+features\b|\bbug\s*fixes\b|"
                r"\bfixes\s+(?:bugs|issues)\b|\bperformance\s+improvements\b"),
     "claims what a release contains, but no tool read a changelog"),
    (re.compile(r"(?i)\bno\s+lockfile\s+(?:was\s+)?(?:present|exists?|found)?\s*"
                r"(?:in|for)\s+the\s+repositor\w*|\brepositor\w*\s+has\s+no\s+lockfile\b"),
     "states a lockfile verdict about the whole repository, but only one "
     "manifest was read"),
    (re.compile(r"(?i)\btests?\s+(?:pass|passed|are\s+green)\b"),
     "claims a test result, but no test suite was run"),
)


def _by_normalized(ecosystem: str, mapping: dict) -> dict:
    return {normalize_name(ecosystem, name): value for name, value in mapping.items()}


def check_plan(plan: str, facts: dict) -> dict:
    """Return warnings plus what was checked. Never raises for odd input."""
    plan = plan or ""
    ecosystem = facts.get("ecosystem") or "PyPI"
    dependencies = facts.get("dependencies") or []
    lookups = _by_normalized(ecosystem, facts.get("lookups") or {})
    advisories = _by_normalized(ecosystem, facts.get("advisories") or {})
    lines = plan.splitlines()
    warnings: list[dict] = []

    def warn(code: str, detail: str, package: str | None = None) -> None:
        # Names and versions here came from a public manifest or upstream,
        # so they get the same redaction and bounds as the rest of the
        # response; the package bound matches execution.dependencies.
        warnings.append({"code": code,
                         "package": redact(package)[:214] if package else None,
                         "detail": redact(detail)[:500]})

    for dependency in dependencies:
        name = dependency["name"]
        key = normalize_name(ecosystem, name)
        # Whole name only: Flask must not claim the Flask-Cors row, which
        # a plain substring check did on the real 2026-12-13 plans.
        named = re.compile(r"(?<![A-Za-z0-9._-])" + re.escape(name) +
                           r"(?![A-Za-z0-9._-])", re.IGNORECASE)
        own = [ln for ln in lines if named.search(ln)]
        if not own:
            warn("dependency_missing",
                 f"{name} was in the manifest but is not named in the plan.", name)
            continue
        lookup = lookups.get(key) or {}
        advisory = advisories.get(key) or {}
        known = {v for v in (dependency.get("check_version"),
                             lookup.get("latest_version"),
                             advisory.get("version_checked")) if v}
        known.update(advisory.get("fixed_in") or [])
        # The declared spec can hold a second version, e.g. >=6.1,<6.2.
        known.update(_VERSION_TOKEN.findall(dependency.get("declared") or ""))
        latest = lookup.get("latest_version")
        if latest and latest not in plan:
            warn("latest_version_missing",
                 f"The registry said {name} latest is {latest}, "
                 "which appears nowhere in the plan.", name)
        for line in own:
            if not line.lstrip().startswith("|"):
                continue  # table rows carry the versions; prose is looser
            for token in dict.fromkeys(_VERSION_TOKEN.findall(line)):
                if known and token not in known:
                    warn("version_not_from_tools",
                         f"{token} is on the {name} row, but the tools returned "
                         f"only {', '.join(sorted(known))} for it.", name)
            if advisory.get("status") in ("none_found", None) and \
                    re.search(r"(?i)\bsafe\b", line):
                warn("safe_not_supported",
                     f"{name} is called safe, but OSV "
                     + ("found no advisory for the exact version, which is not safe."
                        if advisory else "was not checked for it."), name)
        for advisory_id in advisory.get("ids_shown") or []:
            if advisory_id not in plan:
                warn("advisory_id_missing",
                     f"OSV showed {advisory_id} for {name}, "
                     "but the plan does not name it.", name)

    for host in facts.get("sources") or []:
        if host not in plan:
            warn("source_missing",
                 f"The tools used {host}, but the plan does not name it as a source.")

    for pattern, why in _UNSUPPORTED:
        match = pattern.search(plan)
        if match:
            warn("unsupported_claim",
                 f"The plan says \"{match.group(0)}\", which {why}.")

    return {
        "method": ("deterministic string checks against this run's own tool "
                   "facts; warnings are places to look, not proof either way, "
                   "and the plan was not edited"),
        "dependencies_checked": len(dependencies),
        "sources_checked": list(facts.get("sources") or []),
        "tool_failures": [
            {"tool": redact(f.get("tool") or "")[:60], "code": f.get("code"),
             "name": redact(f["name"])[:214] if isinstance(f.get("name"), str) else None}
            for f in (facts.get("failures") or []) if isinstance(f, dict)],
        "warning_count": len(warnings),
        "warnings": warnings,
    }
