#!/usr/bin/env python3
"""Run PatchTrace.

    python app.py

Works with no keys at all: the page loads, reports "not connected", and
refuses to simulate a run. Set GEMINI_API_KEY and SENTRY_DSN in the
environment for real, traced runs.
"""

from patchtrace.server import main

if __name__ == "__main__":
    main()
