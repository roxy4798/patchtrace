"""Run the real front-end script under Node, when Node is there.

The scenarios live in tests/test_app_js.js and can also be run on their own
with ``node tests/test_app_js.js``. Node is a test tool only: the application
itself is Python, so a machine without Node skips this instead of failing.
No network and no keys either way.
"""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent / "test_app_js.js"


class FrontEndIdempotencyTests(unittest.TestCase):
    def test_page_keeps_the_key_for_an_unknown_outcome(self):
        node = shutil.which("node")
        if node is None:
            self.skipTest("node is not installed, so app.js was not run")
        result = subprocess.run(
            [node, str(SCRIPT)], capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        for line in ("network_reject keys_same=true",
                     "409_in_progress keys_same=true",
                     "edge_502_html keys_same=true",
                     "edge_504_html keys_same=true",
                     "server_502_with_run_id keys_same=false",
                     "refresh_sessionstorage fields_restored=true keys_same=true"):
            self.assertIn(line, result.stdout)


if __name__ == "__main__":
    unittest.main()
