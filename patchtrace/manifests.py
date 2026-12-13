"""Parsers for requirements.txt and package.json.

Deliberately a reader, not a resolver. It reports what the file declares,
keeps at most eight dependencies so one run stays small and cheap, and
says out loud when it truncated or skipped something. It never guesses a
version that is not written in the file: ``check_version`` is the first
plain version in the declaration, or None.
"""

from __future__ import annotations

import json
import re

from .security import ToolError, normalize_name

MAX_DEPENDENCIES = 8

_VERSION_TOKEN = re.compile(r"[0-9][A-Za-z0-9.!+_-]*")
_REQUIREMENT = re.compile(
    r"^(?P<name>[A-Za-z0-9][A-Za-z0-9._-]*)"
    r"(?:\[[A-Za-z0-9,._-]+\])?\s*(?P<spec>(?:===?|~=|!=|<=|>=|<|>).*)?$"
)
_NON_REGISTRY_NPM = ("file:", "link:", "workspace:", "git+", "http:", "https:", "github:")


def _check_version(declared: str) -> str | None:
    match = _VERSION_TOKEN.search(declared)
    if not match:
        return None
    # A trailing dot or dash is punctuation, not part of a version.
    return match.group(0).rstrip(".-_") or None


def _finish(ecosystem: str, found: list[dict], skipped: list[str]) -> dict:
    seen: set[str] = set()
    unique: list[dict] = []
    for dep in found:
        key = normalize_name(ecosystem, dep["name"])
        if key in seen:
            continue
        seen.add(key)
        unique.append(dep)
    return {
        "ecosystem": ecosystem,
        "dependencies": unique[:MAX_DEPENDENCIES],
        "total_found": len(unique),
        "truncated": len(unique) > MAX_DEPENDENCIES,
        "skipped": skipped[:8],
    }


def parse_requirements(text: str) -> dict:
    found: list[dict] = []
    skipped: list[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        # Inline comments in pip files need whitespace before the hash.
        line = re.split(r"\s+#", line, maxsplit=1)[0].strip().rstrip("\\").strip()
        if not line:
            continue
        if line.startswith(("-", "--")):
            skipped.append("pip option line")
            continue
        if "://" in line or " @ " in line:
            skipped.append("direct URL requirement")
            continue
        requirement, _, _marker = line.partition(";")
        match = _REQUIREMENT.match(requirement.strip())
        if not match:
            skipped.append("unreadable requirement line")
            continue
        spec = (match.group("spec") or "").strip()
        # Hash pins and other trailing options are not version information.
        spec = spec.split(" --")[0].strip()
        found.append(
            {
                "name": match.group("name"),
                "declared": spec or "(unpinned)",
                "check_version": _check_version(spec),
                "pinned": spec.startswith("==") and "," not in spec,
                "group": "requirements",
            }
        )
    return _finish("PyPI", found, skipped)


def parse_package_json(text: str) -> dict:
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        raise ToolError("bad_manifest", "package.json is not valid JSON.") from None
    if not isinstance(data, dict):
        raise ToolError("bad_manifest", "package.json is not a JSON object.")
    found: list[dict] = []
    skipped: list[str] = []
    for group in ("dependencies", "devDependencies"):
        block = data.get(group) or {}
        if not isinstance(block, dict):
            skipped.append(f"{group} is not an object")
            continue
        for name, declared in block.items():
            if not isinstance(name, str) or not isinstance(declared, str):
                skipped.append("non-text dependency entry")
                continue
            if declared.startswith(_NON_REGISTRY_NPM):
                skipped.append(f"non-registry dependency {name[:80]}")
                continue
            found.append(
                {
                    "name": name,
                    "declared": declared,
                    "check_version": _check_version(declared),
                    "pinned": bool(re.fullmatch(r"[0-9][A-Za-z0-9.!+_-]*", declared)),
                    "group": group,
                }
            )
    result = _finish("npm", found, skipped)
    if isinstance(data.get("name"), str):
        result["package_name"] = data["name"][:214]
    return result


def parse_manifest(path: str, text: str) -> dict:
    if path.endswith("package.json"):
        return parse_package_json(text)
    return parse_requirements(text)
