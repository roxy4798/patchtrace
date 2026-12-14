"""Environment configuration.

Only four variables exist, on purpose:

- ``GEMINI_API_KEY``  Google Gemini API key (never logged or returned)
- ``SENTRY_DSN``      Sentry DSN (never logged or returned)
- ``GEMINI_MODEL``    optional model override
- ``PORT``            optional HTTP port

The app must stay honest without any of them: it boots, serves the UI,
reports "not connected", and refuses to invent a run.
"""

from __future__ import annotations

import importlib.util
import os
import re
from dataclasses import dataclass

DEFAULT_MODEL = "gemini-3.5-flash-lite"
DEFAULT_PORT = 8000


@dataclass(frozen=True)
class Settings:
    gemini_api_key: str | None
    sentry_dsn: str | None
    model: str
    port: int

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key)

    @property
    def sentry_configured(self) -> bool:
        return bool(self.sentry_dsn)


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


def get_settings(env: dict | None = None) -> Settings:
    env = os.environ if env is None else env
    raw_port = _clean(env.get("PORT"))
    try:
        port = int(raw_port) if raw_port else DEFAULT_PORT
    except ValueError:
        port = DEFAULT_PORT
    if not (1 <= port <= 65535):
        port = DEFAULT_PORT
    model = _clean(env.get("GEMINI_MODEL")) or DEFAULT_MODEL
    # A model name is shown in the UI and sent to Sentry, so keep it boring.
    if len(model) > 100 or any(c in model for c in " \t\r\n/\\?#@"):
        model = DEFAULT_MODEL
    return Settings(
        gemini_api_key=_clean(env.get("GEMINI_API_KEY")),
        sentry_dsn=_clean(env.get("SENTRY_DSN")),
        model=model,
        port=port,
    )


_COMMIT_SHA = re.compile(r"^[0-9a-fA-F]{40}$")


def deployment_commit(env: dict | None = None) -> str | None:
    """The commit Railway says triggered this deployment, or None.

    Railway provides ``RAILWAY_GIT_COMMIT_SHA`` only when the deploy came
    from a GitHub trigger (docs.railway.com/variables/reference), so a
    local run or a CLI deploy honestly has no value here. Anything that
    is not one plain 40 character SHA is treated as absent, because this
    string is shown on a public status endpoint.
    """
    env = os.environ if env is None else env
    value = _clean(env.get("RAILWAY_GIT_COMMIT_SHA"))
    return value.lower() if value and _COMMIT_SHA.match(value) else None


def sdk_available(module: str) -> bool:
    """True if a module can be imported, without importing it."""
    try:
        return importlib.util.find_spec(module) is not None
    except (ImportError, ValueError):
        return False
