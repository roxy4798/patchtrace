"""Input validation, the allowlisted HTTP fetcher, rate limiting, redaction.

The model chooses which tools to call, so tool arguments are untrusted
input, exactly like the form fields. Everything a tool can reach is built
here from validated parts:

- hosts are an exact allowlist, scheme is always https, no credentials,
  no custom ports, no fragments, and redirects may only stay on the list;
- repository, path, package and version strings are matched against
  narrow patterns before they are ever put in a URL;
- every response has a timeout and a hard size cap;
- secrets are scrubbed out of anything that could reach a log, a span
  attribute, or an HTTP response.
"""

from __future__ import annotations

import http.client
import json
import os
import re
import socket
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from urllib.parse import urlsplit

ALLOWED_HOSTS = frozenset(
    {
        "raw.githubusercontent.com",
        # Only to resolve HEAD to one commit SHA before the manifest is
        # read (see tools.ToolRunner._resolve_commit). Same rules as the
        # rest: https, no credentials, no custom port, bounded answer.
        "api.github.com",
        "pypi.org",
        "registry.npmjs.org",
        "api.osv.dev",
    }
)

SUPPORTED_MANIFESTS = ("requirements.txt", "package.json")
ECOSYSTEMS = ("PyPI", "npm")
HARNESSES = ("v1", "v2")


class ValidationError(ValueError):
    """Caller supplied something we refuse to use."""


class ToolError(Exception):
    """A tool failed in a way the model (and the trace) should see."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


# --------------------------------------------------------------------------
# Validation
# --------------------------------------------------------------------------

_OWNER = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$")
_REPO = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
_PATH_SEGMENT = re.compile(r"^[A-Za-z0-9._-]+$")
_PYPI_NAME = re.compile(r"^(?:[A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9])$")
_NPM_NAME = re.compile(
    r"^(?:@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*$"
)
_VERSION = re.compile(r"^[0-9][A-Za-z0-9.!+_-]{0,63}$")
_SESSION = re.compile(r"^[A-Za-z0-9-]{8,64}$")


def validate_repo(value: object) -> str:
    """Accept exactly ``owner/repo`` for a public GitHub repository."""
    if not isinstance(value, str):
        raise ValidationError("Repository must be text in owner/repo form.")
    value = value.strip()
    if value.count("/") != 1:
        raise ValidationError("Repository must look like owner/repo.")
    owner, repo = value.split("/")
    if not _OWNER.match(owner):
        raise ValidationError("That GitHub owner name is not valid.")
    if (
        not _REPO.match(repo)
        or repo in {".", ".."}
        or ".." in repo
        or repo.lower().endswith(".git")
    ):
        raise ValidationError("That GitHub repository name is not valid.")
    return f"{owner}/{repo}"


def validate_manifest_path(value: object) -> str:
    """Accept a plain relative path ending in a supported manifest."""
    if not isinstance(value, str):
        raise ValidationError("Manifest path must be text.")
    value = value.strip()
    if not value or len(value) > 200:
        raise ValidationError("Manifest path is empty or too long.")
    if any(c in value for c in "\\%?#:@ \t\r\n"):
        raise ValidationError("Manifest path contains characters we do not allow.")
    if value.startswith("/") or "//" in value:
        raise ValidationError("Manifest path must be relative to the repository.")
    segments = value.split("/")
    for segment in segments:
        if segment in {"", ".", ".."} or not _PATH_SEGMENT.match(segment):
            raise ValidationError("Manifest path contains a segment we do not allow.")
    if segments[-1] not in SUPPORTED_MANIFESTS:
        raise ValidationError(
            "Only requirements.txt and package.json are supported."
        )
    return value


def validate_harness(value: object) -> str:
    if value not in HARNESSES:
        raise ValidationError("Harness must be v1 or v2.")
    return str(value)


def validate_ecosystem(value: object) -> str:
    if value not in ECOSYSTEMS:
        raise ValidationError("Ecosystem must be PyPI or npm.")
    return str(value)


def validate_package_name(ecosystem: str, value: object) -> str:
    if not isinstance(value, str):
        raise ValidationError("Package name must be text.")
    value = value.strip()
    if not value or len(value) > 214:
        raise ValidationError("Package name is empty or too long.")
    if ecosystem == "PyPI":
        if not _PYPI_NAME.match(value) or "/" in value:
            raise ValidationError("That PyPI package name is not valid.")
    else:
        if not _NPM_NAME.match(value) or ".." in value:
            raise ValidationError("That npm package name is not valid.")
    return value


def validate_version(value: object) -> str:
    if not isinstance(value, str):
        raise ValidationError("Version must be text.")
    value = value.strip()
    if not _VERSION.match(value):
        raise ValidationError("That version string is not a plain version.")
    return value


def validate_session_id(value: object) -> str | None:
    """The browser's own session id, or None. Never invented server-side."""
    if value is None or value == "":
        return None
    if not isinstance(value, str) or not _SESSION.match(value):
        raise ValidationError("Session id is not valid.")
    return value


def normalize_name(ecosystem: str, name: str) -> str:
    if ecosystem == "PyPI":
        return re.sub(r"[-_.]+", "-", name).lower()
    return name.lower()


# --------------------------------------------------------------------------
# Redaction
# --------------------------------------------------------------------------

_SECRET_PATTERNS = (
    # Sentry DSN style: https://<key>@host/project
    re.compile(r"https://[A-Za-z0-9]{8,}@[^\s\"']+"),
    re.compile(r"(?i)\b(api[_-]?key|dsn|token|secret|password)\s*[:=]\s*[^\s\"',}]+"),
    re.compile(r"(?i)\bauthorization\s*[:=]\s*[^\s\"',}]+(?:\s+[^\s\"',}]+)?"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{10,}\b"),
    re.compile(r"\bsk-[0-9A-Za-z_-]{10,}\b"),
)


def redact(text: object) -> str:
    """Scrub configured secrets and secret-shaped strings from text."""
    out = "" if text is None else str(text)
    for var in ("GEMINI_API_KEY", "SENTRY_DSN"):
        value = os.environ.get(var, "").strip()
        if len(value) >= 8:
            out = out.replace(value, "[redacted]")
    for pattern in _SECRET_PATTERNS:
        out = pattern.sub("[redacted]", out)
    return out


# --------------------------------------------------------------------------
# Allowlisted HTTP
# --------------------------------------------------------------------------


def assert_allowed_url(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme != "https":
        raise ToolError("blocked_url", "Only https URLs are allowed.")
    if parts.hostname not in ALLOWED_HOSTS:
        raise ToolError("blocked_url", "That host is not on the allowlist.")
    if parts.username or parts.password:
        raise ToolError("blocked_url", "URLs with credentials are not allowed.")
    if parts.port not in (None, 443):
        raise ToolError("blocked_url", "Custom ports are not allowed.")
    if parts.fragment:
        raise ToolError("blocked_url", "URL fragments are not allowed.")
    return url


class _AllowlistRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Follow a redirect only if the target is still on the allowlist."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        assert_allowed_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _default_opener():
    return urllib.request.build_opener(_AllowlistRedirectHandler())


def read_limited(stream, max_bytes: int, deadline: float | None = None,
                 clock=time.monotonic) -> bytes:
    """Read at most ``max_bytes``, and finish by ``deadline`` if given.

    A socket timeout is per blocking operation, so a server dripping one
    byte just inside every timeout could hold a tool call far past its
    stated limit. Reading in chunks against one deadline closes that:
    the check runs between chunks, so one blocked read can still last up
    to the socket timeout, but the whole body cannot creep past it.
    """
    chunks: list[bytes] = []
    total = 0
    while True:
        if deadline is not None and clock() >= deadline:
            raise ToolError("timeout", "Upstream response did not finish in time.")
        chunk = stream.read(min(64 * 1024, max_bytes + 1 - total))
        if not chunk:
            return b"".join(chunks)
        chunks.append(chunk)
        total += len(chunk)
        if total > max_bytes:
            raise ToolError(
                "response_too_large",
                f"Response exceeded the {max_bytes} byte limit and was dropped.",
            )


def fetch_bytes(
    url: str,
    *,
    timeout: float,
    max_bytes: int,
    json_body: dict | None = None,
    accept: str = "application/json",
    opener=None,
) -> bytes:
    """GET (or POST JSON) an allowlisted URL with timeout and size cap.

    Error messages never echo a response body: an upstream error page is
    not something we want in a span, a log line, or the model's context.
    """
    assert_allowed_url(url)
    headers = {
        "Accept": accept,
        "User-Agent": "PatchTrace/1.0 (dependency upgrade planner)",
    }
    data = None
    method = "GET"
    if json_body is not None:
        data = json.dumps(json_body).encode("utf-8")
        headers["Content-Type"] = "application/json"
        method = "POST"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    opener = opener or _default_opener()
    # One deadline for the whole request, not one per socket operation:
    # ``timeout`` now bounds connect plus body together.
    deadline = time.monotonic() + timeout
    try:
        with opener.open(request, timeout=timeout) as response:
            # A redirect chain could still land somewhere unexpected if a
            # handler is swapped in tests, so check the final URL too.
            final = response.geturl()
            if final:
                assert_allowed_url(final)
            declared = response.headers.get("Content-Length")
            if declared and declared.isdigit() and int(declared) > max_bytes:
                raise ToolError(
                    "response_too_large",
                    f"Response declared {declared} bytes, over the {max_bytes} byte limit.",
                )
            return read_limited(response, max_bytes, deadline=deadline)
    except ToolError:
        raise
    except urllib.error.HTTPError as exc:
        raise ToolError(f"http_{exc.code}", f"Upstream answered HTTP {exc.code}.") from None
    except (TimeoutError, socket.timeout):
        raise ToolError("timeout", f"Upstream did not answer within {timeout:g}s.") from None
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, (TimeoutError, socket.timeout)):
            raise ToolError("timeout", f"Upstream did not answer within {timeout:g}s.") from None
        raise ToolError("network_error", "Could not reach the upstream host.") from None
    except (OSError, http.client.HTTPException):
        # A reset, TLS failure or truncated response can escape urllib as
        # one of these rather than URLError. It is still one failed tool
        # call (and, in v2, a transient one), not a crashed run.
        raise ToolError("network_error", "Could not reach the upstream host.") from None


# --------------------------------------------------------------------------
# Rate limiting
# --------------------------------------------------------------------------


class RateLimiter:
    """Small in-memory sliding window, per client address."""

    def __init__(self, limit: int = 6, window_seconds: float = 600.0, clock=time.monotonic):
        self.limit = limit
        self.window = window_seconds
        self.clock = clock
        self._hits: dict[str, deque] = {}
        self._lock = threading.Lock()

    def _current(self, key: str, now: float) -> deque:
        hits = self._hits.setdefault(key, deque())
        while hits and now - hits[0] >= self.window:
            hits.popleft()
        return hits

    def would_allow(self, key: str) -> bool:
        """Check without recording, so a paired limiter can be asked too."""
        with self._lock:
            return len(self._current(key, self.clock())) < self.limit

    def record(self, key: str) -> None:
        with self._lock:
            now = self.clock()
            self._current(key, now).append(now)

    def allow(self, key: str) -> bool:
        now = self.clock()
        with self._lock:
            hits = self._current(key, now)
            if len(hits) >= self.limit:
                return False
            hits.append(now)
            return True
