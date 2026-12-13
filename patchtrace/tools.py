"""The three real tools, and the two harnesses that shape their results.

A run is bound to one repository and one manifest. The model decides the
order and the calls, but it cannot wander: ``fetch_manifest`` only accepts
the repository the person asked about, and package tools only accept names
that were actually in that manifest.

The harnesses are the before/after of this project, and neither is faked:

- **v1** is the first version most of us would write. Calls run one after
  another, nothing is cached, and tool results carry most of what the
  registry sent back (clipped only to a safe ceiling). It works. It is
  just slow and it feeds the model a lot of text it never needed.
- **v2** is a candidate set of changes prepared before any real trace,
  to be tested against v1 with Sentry traces: duplicate calls
  in a batch are dropped, identical calls inside a run are cached,
  independent calls run in parallel, results keep only the fields the
  plan needs, a transient failure gets one retry, and the model's output
  is capped (see ``agent.py``).

No delay for show (the only sleeps are the retry backoffs below), no
invented errors, no artificial payloads.
"""

from __future__ import annotations

import json
import threading
import time
from dataclasses import dataclass
from urllib.parse import quote

from .manifests import parse_manifest
from .security import (
    ToolError,
    ValidationError,
    fetch_bytes,
    normalize_name,
    validate_ecosystem,
    validate_manifest_path,
    validate_package_name,
    validate_repo,
    validate_version,
)

MANIFEST_MAX_BYTES = 256 * 1024
REGISTRY_MAX_BYTES = 8 * 1024 * 1024
OSV_MAX_BYTES = 1024 * 1024

# Ceilings for one tool result handed to the model, in JSON characters.
RESULT_BUDGET = {"v1": 12_000, "v2": 2_500}
# Same timeout in both harnesses on purpose (audit 2026-12-13). A shorter
# v2 timeout was not one of the documented v2 fixes, and it would let a
# slow upstream change what data v2 gets, not just how fast it gets it.
TIMEOUTS = {"v1": 15.0, "v2": 15.0}
# OSV alone, and exactly the same in both harnesses (re-locked 2026-12-13,
# before any real run; see docs/EXPERIMENT-PROTOCOL.md). One bounded public
# OSV request had already timed out at 15 seconds, so a single 15 second
# wait per dependency was likely to buy eight unknowns. Three 5 second
# attempts with 0.5 then 1.0 second backoff bound one check at about 16.5
# seconds of waiting (urllib's timeout is per blocking operation, not a
# hard total), close to the old single wait, while giving a transient
# failure two more chances. This is shared infrastructure, not a v2 change.
OSV_TIMEOUT_SECONDS = 5.0
OSV_BACKOFFS = (0.5, 1.0)  # after attempt 1, after attempt 2; 3 attempts max
# HTTP 429 is deliberately absent: a rate limit is a hard stop for that
# call, never something to retry into. 4xx, bad JSON and validation errors
# are not retried either.
_TRANSIENT = {"timeout", "network_error", "http_500", "http_502", "http_503", "http_504"}

TOOL_DESCRIPTIONS = {
    "fetch_manifest": (
        "Fetch and parse the dependency manifest of the public GitHub "
        "repository being reviewed. Call this first."
    ),
    "lookup_package": (
        "Look up one dependency from the manifest in its registry "
        "(PyPI or npm) and return the latest published version."
    ),
    "check_advisories": (
        "Ask OSV.dev which known advisories affect one exact version of "
        "one dependency from the manifest."
    ),
}


@dataclass
class ToolOutcome:
    result: dict
    cache_hit: bool = False


def _clip(value: object, limit: int) -> str | None:
    if not isinstance(value, str) or not value:
        return None
    value = value.strip()
    return value if len(value) <= limit else value[:limit] + "…"


def _dict(value: object) -> dict:
    return value if isinstance(value, dict) else {}


def _strings(value: object, count: int, limit: int = 200) -> list[str]:
    if not isinstance(value, (list, tuple)):
        return []
    out = []
    for item in value[:count]:
        clipped = _clip(item, limit)
        if clipped:
            out.append(clipped)
    return out


def enforce_budget(result: dict, harness: str) -> dict:
    """Last-resort ceiling so one tool result can never flood the context."""
    budget = RESULT_BUDGET[harness]
    if len(json.dumps(result, ensure_ascii=False)) <= budget:
        return result
    trimmed = dict(result)
    for key in ("description", "raw_text", "readme", "classifiers", "versions_as_returned"):
        trimmed.pop(key, None)
        if len(json.dumps(trimmed, ensure_ascii=False)) <= budget:
            break
    trimmed["result_truncated"] = True
    # An old package can have a long advisory list. Shorten the list and
    # say so, rather than dropping the advisories altogether.
    if isinstance(trimmed.get("advisories"), list):
        trimmed["advisories"] = [dict(a) for a in trimmed["advisories"]]
        while (
            len(json.dumps(trimmed, ensure_ascii=False)) > budget
            and len(trimmed["advisories"]) > 1
        ):
            trimmed["advisories"].pop()
        if len(json.dumps(trimmed, ensure_ascii=False)) > budget:
            for advisory in trimmed["advisories"]:
                advisory.pop("details", None)
                advisory.pop("references", None)
        trimmed["advisories_shown"] = len(trimmed["advisories"])
    if len(json.dumps(trimmed, ensure_ascii=False)) > budget:
        # Keep the identifying fields only; never return a half-cut JSON.
        # advisory_status and advisory_count survive trimming: dropping the
        # list must never turn "advisories found" into an unknown.
        keep = ("source", "name", "ecosystem", "latest_version", "version_checked",
                "advisory_status", "advisory_count", "result_truncated")
        trimmed = {k: trimmed[k] for k in keep if k in trimmed}
        if "advisory_count" in trimmed:
            trimmed["advisories_shown"] = 0
    return trimmed


# --------------------------------------------------------------------------
# Result shaping: this is most of the v1 -> v2 difference
# --------------------------------------------------------------------------


def shape_pypi(data: dict, harness: str) -> dict:
    info = _dict(data.get("info"))
    if not _clip(info.get("name"), 214) or not _clip(info.get("version"), 64):
        # A 200 without the fields the plan needs is a failed check, not a
        # successful lookup with no latest version.
        raise ToolError("bad_upstream_json", "PyPI did not return a package name and version.")
    result = {
        "source": "pypi.org",
        "ecosystem": "PyPI",
        "name": info.get("name"),
        "latest_version": info.get("version"),
        "summary": _clip(info.get("summary"), 200 if harness == "v2" else 400),
        "requires_python": info.get("requires_python"),
    }
    if harness == "v1":
        releases = _dict(data.get("releases"))
        result.update(
            {
                "author": _clip(info.get("author"), 200),
                "license": _clip(info.get("license"), 200),
                "home_page": _clip(info.get("home_page"), 300),
                "project_urls": {
                    str(k)[:60]: _clip(v, 300)
                    for k, v in list(_dict(info.get("project_urls")).items())[:8]
                },
                "classifiers": _strings(info.get("classifiers"), 20),
                "requires_dist": _strings(info.get("requires_dist"), 20),
                "keywords": _clip(info.get("keywords"), 300),
                "release_count": len(releases),
                "versions_as_returned": _strings(list(releases), 30, 40),
                "description": _clip(info.get("description"), 2_500),
            }
        )
    return enforce_budget({k: v for k, v in result.items() if v not in (None, [], {})}, harness)


def shape_npm(data: dict, harness: str) -> dict:
    if not _clip(data.get("name"), 214) or not _clip(data.get("version"), 64):
        raise ToolError("bad_upstream_json", "npm did not return a package name and version.")
    result = {
        "source": "registry.npmjs.org",
        "ecosystem": "npm",
        "name": data.get("name"),
        "latest_version": data.get("version"),
        "summary": _clip(data.get("description"), 200 if harness == "v2" else 400),
        "engines": data.get("engines") if isinstance(data.get("engines"), dict) else None,
    }
    if harness == "v1":
        result.update(
            {
                "license": _clip(data.get("license"), 200),
                "homepage": _clip(data.get("homepage"), 300),
                "keywords": _strings(data.get("keywords"), 20, 60),
                "dependencies": {
                    str(k)[:80]: str(v)[:60]
                    for k, v in list(_dict(data.get("dependencies")).items())[:20]
                },
                "dev_dependencies": {
                    str(k)[:80]: str(v)[:60]
                    for k, v in list(_dict(data.get("devDependencies")).items())[:20]
                },
                "maintainers": _strings(
                    [m.get("name") for m in data.get("maintainers") or [] if isinstance(m, dict)],
                    10, 60,
                ),
                "dist_tags": data.get("dist-tags") if isinstance(data.get("dist-tags"), dict) else None,
                "readme": _clip(data.get("readme"), 2_500),
            }
        )
    return enforce_budget({k: v for k, v in result.items() if v not in (None, [], {})}, harness)


def _fixed_versions(vuln: dict) -> list[str]:
    fixed: list[str] = []
    affected_list = vuln.get("affected")
    for affected in affected_list if isinstance(affected_list, list) else []:
        ranges = _dict(affected).get("ranges")
        for rng in ranges if isinstance(ranges, list) else []:
            events = _dict(rng).get("events")
            for event in events if isinstance(events, list) else []:
                event = _dict(event)
                value = event.get("fixed")
                if isinstance(value, str) and value not in fixed:
                    fixed.append(value[:64])
    return fixed[:5]


def shape_osv(data: dict, ecosystem: str, name: str, version: str, harness: str) -> dict:
    # OSV answers a successful query with no matches as an object without
    # "vulns". That, and only that shape, means none found. Anything else
    # malformed is a failed check, never a count: a string used to be
    # counted by its length and a non-object entry counted with no id.
    vulns = data.get("vulns", [])
    if not isinstance(vulns, list) or not all(isinstance(v, dict) for v in vulns):
        raise ToolError("bad_upstream_json", "OSV advisories were not a list of objects.")
    advisories = []
    for vuln in vulns[:10]:
        entry = {
            "id": _clip(vuln.get("id"), 80),
            "summary": _clip(vuln.get("summary"), 160 if harness == "v2" else 300),
            "fixed_in": _fixed_versions(vuln),
        }
        if harness == "v1":
            entry.update(
                {
                    "aliases": _strings(vuln.get("aliases"), 6, 80),
                    "published": _clip(vuln.get("published"), 40),
                    "modified": _clip(vuln.get("modified"), 40),
                    "details": _clip(vuln.get("details"), 800),
                    "references": _strings(
                        [r.get("url") for r in vuln.get("references") or [] if isinstance(r, dict)],
                        5, 300,
                    ),
                }
            )
        advisories.append({k: v for k, v in entry.items() if v not in (None, [], {})})
    return enforce_budget(
        {
            "source": "api.osv.dev",
            "ecosystem": ecosystem,
            "name": name,
            "version_checked": version,
            # One of found / none_found here; a failed call is not_checked
            # (see agent.py). none_found means OSV answered and knows no
            # advisory for this exact version, never "safe".
            "advisory_status": "found" if vulns else "none_found",
            "advisory_count": len(vulns),
            "advisories_shown": len(advisories),
            "advisories": advisories,
        },
        harness,
    )


# --------------------------------------------------------------------------
# The runner
# --------------------------------------------------------------------------


class ToolRunner:
    def __init__(self, repo: str, manifest_path: str, harness: str, fetcher=fetch_bytes):
        self.repo = validate_repo(repo)
        self.manifest_path = validate_manifest_path(manifest_path)
        self.harness = harness
        self.fetcher = fetcher
        self.manifest: dict | None = None
        self._cache: dict[str, dict] = {}
        # tool_calls counts calls that reached execute(), cache hits
        # included. Calls the model requested but v2 dropped as batch
        # duplicates never reach execute(), so they are counted apart
        # (see agent.execute_tool_calls), as are retries, which happen
        # inside one fetch and used to be invisible in every record.
        # retries counts retry attempts actually made: shared OSV retries
        # in both harnesses, plus the one v2 retry for other tools.
        self.tool_calls = 0
        self.tool_calls_requested = 0
        self.tool_calls_deduped = 0
        self.cache_hits = 0
        self.failures = 0
        self.retries = 0
        self._lock = threading.Lock()

    @property
    def dependency_count(self) -> int:
        return len(self.manifest["dependencies"]) if self.manifest else 0

    def note_requested(self, requested: int, deduped: int = 0) -> None:
        """Record one model batch before execution, the same in v1 and v2."""
        with self._lock:
            self.tool_calls_requested += requested
            self.tool_calls_deduped += deduped

    # -- plumbing ----------------------------------------------------------

    def _fetch(self, url: str, *, max_bytes: int, json_body=None,
               accept="application/json", osv: bool = False) -> bytes:
        if osv:
            timeout, backoffs = OSV_TIMEOUT_SECONDS, OSV_BACKOFFS
        else:
            timeout = TIMEOUTS[self.harness]
            backoffs = (0.4,) if self.harness == "v2" else ()
        for attempt in range(len(backoffs) + 1):
            try:
                return self.fetcher(
                    url,
                    timeout=timeout,
                    max_bytes=max_bytes,
                    json_body=json_body,
                    accept=accept,
                )
            except ToolError as exc:
                if attempt >= len(backoffs) or exc.code not in _TRANSIENT:
                    raise
                with self._lock:
                    self.retries += 1
                time.sleep(backoffs[attempt])  # retry backoff, not a delay for show
        raise ToolError("network_error", "Upstream request failed.")  # pragma: no cover

    def _fetch_json(self, url: str, *, max_bytes: int, json_body=None,
                    osv: bool = False) -> dict:
        raw = self._fetch(url, max_bytes=max_bytes, json_body=json_body, osv=osv)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ToolError("bad_upstream_json", "Upstream did not return valid JSON.") from None
        if not isinstance(data, dict):
            raise ToolError("bad_upstream_json", "Upstream JSON was not an object.")
        return data

    def _require_manifest_package(self, ecosystem: str, name: str) -> dict:
        if self.manifest is None:
            raise ToolError(
                "manifest_not_fetched",
                "Call fetch_manifest first; package tools only work on its dependencies.",
            )
        if ecosystem != self.manifest["ecosystem"]:
            raise ToolError(
                "wrong_ecosystem",
                f"This manifest is {self.manifest['ecosystem']}, not {ecosystem}.",
            )
        for dependency in self.manifest["dependencies"]:
            if normalize_name(ecosystem, dependency["name"]) == normalize_name(ecosystem, name):
                return dependency
        raise ToolError(
            "package_not_in_manifest",
            "That package is not in the manifest being reviewed.",
        )

    # -- tools -------------------------------------------------------------

    def fetch_manifest(self, repo: object, manifest_path: object) -> dict:
        repo = validate_repo(repo)
        manifest_path = validate_manifest_path(manifest_path)
        if repo.lower() != self.repo.lower() or manifest_path != self.manifest_path:
            raise ToolError(
                "outside_requested_repo",
                "This run is bound to the repository and manifest the person asked about.",
            )
        # HEAD lets GitHub resolve the default branch; we never guess a
        # branch name and the model cannot supply a ref.
        url = (
            "https://raw.githubusercontent.com/"
            f"{quote(self.repo, safe='/')}/HEAD/{quote(self.manifest_path, safe='/')}"
        )
        raw = self._fetch(url, max_bytes=MANIFEST_MAX_BYTES, accept="text/plain")
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            raise ToolError("bad_manifest", "Manifest is not UTF-8 text.") from None
        parsed = parse_manifest(self.manifest_path, text)
        self.manifest = parsed
        result = {
            "source": "raw.githubusercontent.com",
            "repo": self.repo,
            "manifest_path": self.manifest_path,
            **parsed,
        }
        if self.harness == "v1":
            # The naive version handed the model the file as well as the
            # parse, because that felt helpful at the time.
            result["raw_text"] = _clip(text, 4_000)
        return enforce_budget(result, self.harness)

    def lookup_package(self, ecosystem: object, name: object) -> dict:
        ecosystem = validate_ecosystem(ecosystem)
        name = validate_package_name(ecosystem, name)
        self._require_manifest_package(ecosystem, name)
        if ecosystem == "PyPI":
            url = f"https://pypi.org/pypi/{quote(name, safe='')}/json"
            return shape_pypi(self._fetch_json(url, max_bytes=REGISTRY_MAX_BYTES), self.harness)
        url = f"https://registry.npmjs.org/{quote(name, safe='@')}/latest"
        return shape_npm(self._fetch_json(url, max_bytes=REGISTRY_MAX_BYTES), self.harness)

    def check_advisories(self, ecosystem: object, name: object, version: object) -> dict:
        ecosystem = validate_ecosystem(ecosystem)
        name = validate_package_name(ecosystem, name)
        version = validate_version(version)
        dependency = self._require_manifest_package(ecosystem, name)
        if version != dependency.get("check_version"):
            # The manifest is the source of truth, not the model: checking
            # some other version would return real advisories for the
            # wrong thing, and an unpinned entry has no version to check.
            raise ToolError(
                "version_not_in_manifest",
                "Advisories are only checked for the exact check_version in the manifest.",
            )
        data = self._fetch_json(
            "https://api.osv.dev/v1/query",
            max_bytes=OSV_MAX_BYTES,
            json_body={
                "package": {"name": name, "ecosystem": ecosystem},
                "version": version,
            },
            osv=True,
        )
        return shape_osv(data, ecosystem, name, version, self.harness)

    # -- dispatch ----------------------------------------------------------

    def execute(self, name: str, args: dict) -> ToolOutcome:
        args = args if isinstance(args, dict) else {}
        key = json.dumps({"tool": name, "args": args}, sort_keys=True, default=str)
        with self._lock:
            self.tool_calls += 1
            if self.harness == "v2" and key in self._cache:
                self.cache_hits += 1
                return ToolOutcome(result=dict(self._cache[key]), cache_hit=True)
        try:
            if name == "fetch_manifest":
                result = self.fetch_manifest(args.get("repo"), args.get("manifest_path"))
            elif name == "lookup_package":
                result = self.lookup_package(args.get("ecosystem"), args.get("name"))
            elif name == "check_advisories":
                result = self.check_advisories(
                    args.get("ecosystem"), args.get("name"), args.get("version")
                )
            else:
                raise ToolError("unknown_tool", f"There is no tool called {name[:60]}.")
        except ValidationError as exc:
            with self._lock:
                self.failures += 1
            raise ToolError("invalid_arguments", str(exc)) from None
        except ToolError:
            with self._lock:
                self.failures += 1
            raise
        if self.harness == "v2":
            with self._lock:
                self._cache[key] = dict(result)
        return ToolOutcome(result=result)
