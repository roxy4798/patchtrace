"""Standard-library HTTP server. No framework, three routes that matter.

GET  /            the page
GET  /api/status  what is connected, without ever naming a secret
POST /api/run     one agent run, or an honest refusal

A run costs real model quota, so the endpoint is small and strict: JSON
only, an 8 KB body, validated fields, per-address and global rate limits,
one agent run at a time, and in-memory idempotency for a caller that sends
an ``Idempotency-Key``. Without a Gemini key it answers 503 and says no
run was made.

The idempotency store is deliberately small and in memory, which only works
with one replica: a restart, a redeploy or a second replica forgets it.
That is a stated limit for this one-process, two-run challenge, not a
production design. See docs/RAILWAY-READINESS-2026-12-13.md.
"""

from __future__ import annotations

import hashlib
import json
import re
import signal
import threading
import time
import uuid
from copy import deepcopy
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from . import tracing
from .agent import AgentError, NotConfigured, run_agent
from .config import deployment_commit, get_settings, sdk_available
from .security import (
    RateLimiter,
    ValidationError,
    redact,
    validate_harness,
    validate_manifest_path,
    validate_repo,
    validate_session_id,
)

STATIC = Path(__file__).parent / "static"
# An exact allowlist, never a directory join with the request path, so no
# spelling of ".." can reach a file that is not named here. data.js is the
# one recorded-evidence source the Studio loads; fonts are local Geist.
STATIC_FILES = {
    "/static/app.css": ("app.css", "text/css; charset=utf-8"),
    "/static/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/static/run-client.js": ("run-client.js", "text/javascript; charset=utf-8"),
    "/static/data.js": ("data.js", "text/javascript; charset=utf-8"),
    "/static/fonts/Geist-Variable.woff2":
        ("fonts/Geist-Variable.woff2", "font/woff2"),
    "/static/fonts/GeistMono-Variable.woff2":
        ("fonts/GeistMono-Variable.woff2", "font/woff2"),
}
MAX_BODY_BYTES = 8 * 1024

# Six runs per ten minutes per address, and twelve an hour in total, so a
# public URL behind a proxy (where addresses may collapse into one bucket,
# or spread across many) still cannot drain the owner's quota quickly.
# Both are in memory: a restart clears them. A duplicate served from the
# idempotency store never reaches either limiter.
LIMITER = RateLimiter(limit=6, window_seconds=600.0)
GLOBAL_LIMITER = RateLimiter(limit=12, window_seconds=3600.0)
_RATE_LIMIT_LOCK = threading.Lock()


def _spend_rate_limit(address: str) -> bool:
    """Record a run in both limiters, or in neither.

    Checking one limiter by recording in it first let a refusal from the
    other limiter spend quota anyway: an address already at its own limit
    could drain the global hour with requests that were all refused. Both
    are asked first, and only a run that passes both is recorded.
    """
    with _RATE_LIMIT_LOCK:
        if not GLOBAL_LIMITER.would_allow("all") or not LIMITER.would_allow(address):
            return False
        GLOBAL_LIMITER.record("all")
        LIMITER.record(address)
        return True

_IDEMPOTENCY_KEY = re.compile(r"^[A-Za-z0-9._-]{16,128}$")
IDEMPOTENCY_TTL_SECONDS = 3600.0
IDEMPOTENCY_MAX_ENTRIES = 32


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


class RunGuard:
    """One run at a time, plus bounded in-memory idempotency.

    ``claim`` is the only door to the agent and it is atomic, so two
    concurrent requests can never both start a run, key or no key. A key
    remembers its payload fingerprint while running and for one hour after
    a finished outcome (success, agent error, or unexpected error: all
    three may have spent quota, so the same key must not spend it again).
    Refusals that made no run (not configured, rate limited, busy) are
    never stored.
    """

    def __init__(self, clock=time.monotonic, ttl=IDEMPOTENCY_TTL_SECONDS,
                 max_entries=IDEMPOTENCY_MAX_ENTRIES):
        self.clock, self.ttl, self.max_entries = clock, ttl, max_entries
        self._lock = threading.Lock()
        self._active = False
        self._entries: dict[str, dict] = {}

    @property
    def run_in_progress(self) -> bool:
        with self._lock:
            return self._active

    def _prune(self, now: float) -> None:
        for key in [k for k, e in self._entries.items()
                    if e["state"] == "finished" and now >= e["expires"]]:
            del self._entries[key]
        finished = sorted((e["expires"], k) for k, e in self._entries.items()
                          if e["state"] == "finished")
        while len(self._entries) > self.max_entries and finished:
            del self._entries[finished.pop(0)[1]]

    def claim(self, key: str | None, fingerprint: str) -> tuple[str, dict | None]:
        """Return (start|replay|in_progress|busy|mismatch, entry or None)."""
        now = self.clock()
        with self._lock:
            self._prune(now)
            entry = self._entries.get(key) if key else None
            if entry is not None:
                if entry["fingerprint"] != fingerprint:
                    return "mismatch", deepcopy(entry)
                if entry["state"] == "finished":
                    return "replay", deepcopy(entry)
                return "in_progress", deepcopy(entry)
            if self._active:
                return "busy", None
            self._active = True
            entry = {"fingerprint": fingerprint, "state": "in_progress",
                     "run_id": uuid.uuid4().hex, "started_at": _utc_now(),
                     "expires": now + self.ttl, "status": None, "payload": None}
            if key:
                self._entries[key] = entry
                self._prune(now)
            return "start", deepcopy(entry)

    def release(self, key: str | None) -> None:
        """No run was made after all: free the slot, store nothing."""
        with self._lock:
            self._active = False
            if key and self._entries.get(key, {}).get("state") == "in_progress":
                del self._entries[key]

    def finish(self, key: str | None, status: int, payload: dict) -> None:
        with self._lock:
            self._active = False
            entry = self._entries.get(key) if key else None
            if entry is not None:
                entry.update(state="finished", status=status,
                             payload=deepcopy(payload),
                             expires=self.clock() + self.ttl)
                self._prune(self.clock())


GUARD = RunGuard()


def status_payload() -> dict:
    settings = get_settings()
    gemini_sdk = sdk_available("google.genai")
    sentry_sdk = sdk_available("sentry_sdk")
    if not settings.gemini_configured:
        gemini_label = "not connected"
    elif not gemini_sdk:
        gemini_label = "key set, SDK missing"
    else:
        gemini_label = "configured"
    if not settings.sentry_configured:
        sentry_label = "not connected"
    elif not sentry_sdk:
        sentry_label = "DSN set, SDK missing"
    else:
        sentry_label = "configured"
    commit = deployment_commit()
    return {
        "model": settings.model,
        "run_in_progress": GUARD.run_in_progress,
        # Which code this process is, when the platform says so. Null
        # locally and on a non-GitHub deploy; see config.deployment_commit.
        # This is the platform's statement, not a hash computed here.
        "deployment": {
            "commit_sha": commit,
            "source": "RAILWAY_GIT_COMMIT_SHA" if commit else None,
        },
        "gemini": {
            "configured": bool(settings.gemini_configured and gemini_sdk),
            "sdk_installed": gemini_sdk,
            "label": gemini_label,
        },
        "sentry": {
            "configured": bool(settings.sentry_configured and sentry_sdk),
            "sdk_installed": sentry_sdk,
            "label": sentry_label,
            **tracing.tracing_status(),
        },
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "PatchTrace/1.0"
    protocol_version = "HTTP/1.1"
    # Socket timeout for reading a request and writing an answer, so a
    # client that drips a body or holds a keep-alive open cannot keep a
    # thread for ever. A run itself is not socket work and has its own
    # deadline in agent.py.
    timeout = 30

    # -- responses ---------------------------------------------------------

    def _send(self, code: int, body: bytes, content_type: str,
              extra_headers: dict | None = None) -> None:
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            # Scripts, fonts and the API are same-origin only. Inline
            # styles are allowed because the graph positions every node
            # with a style attribute; inline script is not, and the page
            # has none. data: images cover the empty favicon.
            "default-src 'self'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; font-src 'self'; "
            "connect-src 'self'; img-src 'self' data:; object-src 'none'; "
            "base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
        )
        for name, value in (extra_headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, code: int, payload: dict, extra_headers: dict | None = None) -> None:
        self._send(
            code,
            json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            "application/json; charset=utf-8",
            {"Cache-Control": "no-store", **(extra_headers or {})},
        )

    def log_message(self, fmt, *args):  # noqa: A002 - stdlib signature
        # Path and status only. Query strings and bodies stay out of logs.
        print(f"{self.client_address[0]} {self.command} {self.path.split('?')[0]}")

    # -- routes ------------------------------------------------------------

    def do_GET(self):  # noqa: N802 - stdlib name
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            self._send(200, (STATIC / "index.html").read_bytes(), "text/html; charset=utf-8")
        elif path in STATIC_FILES:
            name, content_type = STATIC_FILES[path]
            self._send(200, (STATIC / name).read_bytes(), content_type)
        elif path == "/api/status":
            self._json(200, status_payload())
        elif path == "/healthz":
            self._json(200, {"ok": True})
        else:
            self._json(404, {"error": "Not found."})

    def do_HEAD(self):  # noqa: N802
        self.do_GET()

    def do_POST(self):  # noqa: N802
        if self.path.split("?")[0] != "/api/run":
            self._json(404, {"error": "Not found."})
            return
        media_type = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if media_type != "application/json":
            self._json(415, {"error": "Send JSON."})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            self._json(413, {"error": f"Body must be between 1 and {MAX_BODY_BYTES} bytes."})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._json(400, {"error": "Body is not valid JSON."})
            return
        if not isinstance(payload, dict):
            self._json(400, {"error": "Body must be a JSON object."})
            return
        try:
            repo = validate_repo(payload.get("repo"))
            manifest_path = validate_manifest_path(payload.get("manifest_path"))
            harness = validate_harness(payload.get("harness", "v2"))
            session_id = validate_session_id(payload.get("session_id"))
        except ValidationError as exc:
            self._json(400, {"error": str(exc)})
            return

        key = self.headers.get("Idempotency-Key")
        if key is not None and not _IDEMPOTENCY_KEY.match(key):
            self._json(400, {"error": "Idempotency-Key must be 16 to 128 plain characters.",
                             "code": "invalid_idempotency_key"})
            return
        fingerprint = hashlib.sha256(json.dumps(
            {"repo": repo, "manifest_path": manifest_path, "harness": harness,
             "session_id": session_id}, sort_keys=True).encode()).hexdigest()
        action, entry = GUARD.claim(key, fingerprint)
        if action == "replay":
            # The same outcome, byte for byte in meaning, no second agent
            # and no rate-limit token spent.
            self._json(entry["status"], entry["payload"],
                       {"X-Idempotent-Replay": "true"})
            return
        if action == "mismatch":
            self._json(422, {"error": "That Idempotency-Key was already used for a "
                             "different run. Use a new key for a new run.",
                             "code": "idempotency_key_reused",
                             "run_id": entry["run_id"]})
            return
        if action in ("in_progress", "busy"):
            payload = {"error": "A run is already in progress on this server, so no "
                       "second run was started. Wait for it to finish.",
                       "code": "run_in_progress"}
            if entry:
                payload.update(run_id=entry["run_id"], started_at=entry["started_at"])
            self._json(409, payload)
            return

        # From here this request holds the single run slot. Every exit must
        # either finish() a real outcome or release() a refusal, including a
        # rare exception in settings, the SDK check or the limiters: an
        # in-progress entry never expires, so a slot leaked here would
        # refuse every later run until a restart. ``settled`` is set before
        # a response is sent, so the finally only frees a slot that no
        # outcome has claimed.
        stamp = {"run_id": entry["run_id"], "started_at": entry["started_at"]}
        settled = False
        try:
            try:
                settings = get_settings()
                if not settings.gemini_configured or not sdk_available("google.genai"):
                    GUARD.release(key)
                    settled = True
                    self._json(
                        503,
                        {
                            "error": (
                                "Gemini is not connected on this server, so no run was made "
                                "and nothing was simulated. Set GEMINI_API_KEY (and SENTRY_DSN "
                                "for traces), install requirements.txt, and restart."
                            ),
                            "code": "not_configured",
                        },
                    )
                    return
                if not _spend_rate_limit(self.client_address[0]):
                    GUARD.release(key)
                    settled = True
                    self._json(429, {"error": "Too many runs. Wait a few minutes.",
                                     "code": "rate_limited"})
                    return
            except Exception as exc:
                if settled:
                    raise  # the response itself failed; the slot is already free
                # The agent was never called, so no quota was spent and
                # nothing is stored. The run_id tells the page this 500 is
                # this server's final answer, not a proxy losing a run.
                GUARD.release(key)
                settled = True
                self._json(500, {
                    "error": f"The run could not be started ({type(exc).__name__}). "
                             "No run was made.",
                    "code": "run_not_started", **stamp})
                return
            try:
                # The guard's id, not a second one: the response stamp below
                # (which wins in the dict merge) and the invoke_agent span's
                # app.run_id are the same value by construction.
                result = run_agent(repo, manifest_path, harness,
                                   session_id=session_id, run_id=entry["run_id"])
            except NotConfigured as exc:
                GUARD.release(key)
                settled = True
                self._json(503, {"error": redact(str(exc)), "code": "not_configured"})
                return
            except AgentError as exc:
                status, payload = 502, {"error": redact(exc.message), "code": exc.code, **stamp}
            except Exception as exc:  # last resort: never leak a traceback
                status, payload = 500, {
                    "error": f"The run failed unexpectedly ({type(exc).__name__}).",
                    "code": "unexpected_error", **stamp}
            else:
                status, payload = 200, {**result, **stamp, "completed_at": _utc_now()}
            GUARD.finish(key, status, payload)
            settled = True
            self._json(status, payload)
        finally:
            if not settled:
                GUARD.release(key)

def make_server(port: int | None = None, host: str = "0.0.0.0") -> ThreadingHTTPServer:
    settings = get_settings()
    tracing.init_sentry()
    return ThreadingHTTPServer((host, settings.port if port is None else port), Handler)


def main() -> None:
    server = make_server()
    status = status_payload()
    print(f"PatchTrace on http://0.0.0.0:{server.server_address[1]}")
    print(f"  Gemini: {status['gemini']['label']}   Sentry: {status['sentry']['label']}")
    print(f"  Model:  {status['model']}")
    # Railway stops a service with SIGTERM, whose default action would
    # skip the Sentry flush below. shutdown() must come from another
    # thread than serve_forever, hence the small thread. A run in flight
    # is a daemon thread and can still be cut by the platform's own grace
    # period; this only makes the ordinary stop clean.
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(
        target=server.shutdown, daemon=True).start())
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        tracing.flush()
        server.server_close()


if __name__ == "__main__":
    main()
