# Span parenting in the production trace

Checked 15 December 2026, read-only in Sentry, then diagnosed and fixed
locally. The fix is on the separate branch `fix/span-parenting-local`.
Production stays on `main` at
`450eaa04ad33cd5b4d8e86e623966469340e5ed5`; nothing here has been deployed,
and no new Gemini run was made for this fix.

## What Sentry actually shows

Trace `ed24d38c3335413d92129b77bbaf661e`, root `invoke_agent PatchTrace`
span `ac581bee7f05975c`, run `c15ad94bca704464b12bde32781be1b2`.

Only **5 of the 12 tool spans are parented to the root**. The other seven:

| Tool span | Actual `parent_span_id` | That parent is |
| --- | --- | --- |
| `lookup_package` Flask-Cors | `9e8c914b0941ef4d` | the `lookup_package` Flask tool span |
| `lookup_package` gunicorn | `9e8c914b0941ef4d` | the `lookup_package` Flask tool span |
| `lookup_package` Flask-RESTful | `8b68aefcff8ee07d` | the HTTP client span for PyPI Flask |
| `lookup_package` python-decouple | `8b68aefcff8ee07d` | the HTTP client span for PyPI Flask |
| `lookup_package` Werkzeug | `81179e321fdbc412` | the HTTP client span for Flask-RESTful |
| `check_advisories` Werkzeug | `a81048c0b5343fa3` | the HTTP client span for OSV Flask |
| `check_advisories` click | `8b1ae51185d68be1` | the HTTP client span for OSV Werkzeug |

The remaining five (`fetch_manifest`, the Flask, itsdangerous and click
lookups, and the Flask advisory check) are the ones parented to the root.

This is a real second bug, found the same way as the first: by reading the
trace. The tools themselves ran correctly. Durations, tokens, counters,
results and the run id are unaffected; what is wrong is the shape of the
tree, and anything Sentry derives from nesting, such as self time, cannot
be trusted for the parallel batches in this trace. The earlier v2 runs used
the same code path, so their parallel batches should be assumed to have the
same defect unless read span by span.

## Root cause, proven from the deployed code and sentry-sdk 3.1.0

Deployed `patchtrace/agent.py` ran each parallel tool in
`contextvars.copy_context()`, with a comment claiming that kept the active
Sentry span as the parent so tools would stay siblings. Half of that is
true. `copy_context()` copies the ContextVar **bindings**, not the objects
they point at. Sentry keeps its current scope in a ContextVar
(`sentry_sdk/scope.py`), so every worker received a binding to the **same
Scope object**. Verified directly: three copied contexts all return the
identical scope object (`is`, not merely equal).

A span stores the active span on that object. `Span._start` does
`self._scope.span = self`, and `_end` restores whatever span was there
before. `Scope.start_span` takes the parent from `self.span` when none is
given. So parallel workers overwrote each other's active span: whichever
tool or HTTP span started last became the parent of the next span another
worker started, and ending spans restored stale predecessors. That is
exactly the tree above, including tools nested under HTTP spans.

The earlier trace-boundary tests asserted sibling parenting and passed,
because their stub tools returned instantly and the spans barely overlapped.
The assertion was right; the scenario never created the overlap.

## Fix, local only

`tracing.forked_scope()` wraps `sentry_sdk.new_scope()`, which forks the
current scope. The fork keeps the root span active, but starting and ending
spans touches only the copy. Each worker enters it inside its own thread,
after its copied context is running, before executing its tool. No other
behaviour changes: same pool, same order, same results, no new dependency.

On this branch, two code files changed (`patchtrace/agent.py`,
`patchtrace/tracing.py`) plus one new test file
(`tests/test_span_parenting.py`, 6 tests) and corrected documentation.
The deployed product on `main` is untouched.

## Test evidence (expanded 15 December 2026, local only)

`tests/test_span_parenting.py` (722 lines, 6 tests): real sentry-sdk 3.1.0
with default integrations, in-memory transport, `example.invalid` DSN, the
real `run_agent`, `execute_tool_calls` and `start_run_span`, a scripted
model client and stub tools. No Gemini, network, deploy or cost. Each tool
opens a child span that stands in for the HTTP client span (both take their
parent from the current scope; see the limit below), and barriers inside
that child hold spans open together, so the old failure is deterministic
in kind, though the exact wrong-parent count depends on scheduling.

Before, on the deployed code, with only this test file added: **5 of the 6 tests FAIL**; only
sequential v1 passes. In one recorded run of the 12-tool scenario only
3 of 12 tool spans were parented to the root and 9 sat under a sibling's
HTTP span. The original 4+3 barrier test also fails there in the
production shape (lookups under sibling HTTP spans, scope left corrupted
for the next batch).

After, on the fixed copy: **6/6, three consecutive runs**, and the full
Python suite **96 tests, OK** (the earlier 91, which included the original
span test, plus 5 expanded tests; `unittest discover -s tests`).

| Category | Scenario | Result on the fix |
| --- | --- | --- |
| Parallel, 12 tools | 1 fetch, 8 lookups in one batch, 3 advisory checks. The real pool caps a batch at 4 workers, so the lookups overlap in two barrier-held waves of 4 (measured peak 4 open), the checks all 3 together | **12/12 tool spans parented to the agent root**, 12/12 HTTP children under their own tool, 25 spans, one trace |
| Sequential | v1, fetch + 3 lookups + 2 checks | Request order exact, peak concurrency 1, one thread, all parents correct |
| Concurrent agent runs | Two `run_agent` calls, one barrier of 8 across both runs, same package names (function level; production has one run slot) | Two traces, each tree under its own root, no child in the other run |
| Parent consistency | Asserted in every scenario | Every tool off the root, every HTTP span off its own tool, one segment per trace, every parent id resolves inside the trace, no duplicate span ids |
| Trace isolation | Concurrent runs and two sequential runs | No span crosses a trace |
| Context propagation | A `ContextVar` set only on the run thread, plus the worker's active trace and span | Every worker saw its own run's marker, was in that trace, and its active span was the tool span serialised; parallel tools ran off the run thread |
| Exception handling | Parallel batch with a handled `ToolError`, a parallel batch with an unhandled `RuntimeError`, then a clean batch | Failed tool and HTTP spans `error` (handled one also `app.tool.failed` and `error.type`), siblings `ok`, result order kept, the run thread's active span was the root again after each batch, clean batch parented to the root |
| Run ID correlation | Supplied id (12-tool, concurrent) and generated id (sequential, two runs) | `app.run_id` on the root equals the response `run_id` in every case, and the response `sentry_trace_id` equals the trace the SDK used |
| Old shared-trace regression | Two runs on one thread, no supplied ids, parallel batch in each | Two traces, two run ids, both trees correct |

### Existing regression suites on the fixed copy

All run against the fixed copy itself (local Chromium, 127.0.0.1,
scripted or recorded server, no Gemini). The fix changes no UI byte: the
whole-tree code diff against the deployed snapshot is `agent.py`,
`tracing.py` and the new test file, and the two font files hash the same.

- Python: **96 OK** (above).
- `tests/mobile.mjs`: **35/35**.
- `tests/motion-overlap.mjs`: **24/24**.
- `tests/rc-rapid-stress.mjs`: **14/14** (1920: 4,595 frames, 1440: 4,636).
- Browser-forensics on the fixed copy is 100/102, not a full pass. The
  early live failures came from running the test with the wrong virtual
  environment (system Python without `google.genai` and `sentry_sdk`, so the
  scripted live server answered HTTP 503 `not_configured`). The two remaining
  camera checks use fixed waits shorter than flights stretched by VM stalls;
  their end states were correct when measured by condition (968ms and
  1,429ms). The UI bytes are unchanged by the span fix, which touches only
  `patchtrace/agent.py`, `patchtrace/tracing.py`, and the new span-parenting
  test.
- Not rerun: the older probes in `tests/` (`motion-continuity`,
  `motion-adversarial`, `visual-stability`, `visual-stability-edges`,
  `motion-review-probe`). No claim is made for them on the fixed copy.

### Limits, including the independent review's Low findings

See `span-fix-independent-review.md` in this folder (same-model review, no Blocker, High
or Medium; its own 10 checks passed on the fix and 3/10 on the deployed
code). Recorded, not expanded away:

- Only the **current** scope is forked per worker. The isolation scope is
  still shared with the run thread, so HTTP breadcrumbs, the session and
  the propagation-context object are common to the workers. Parenting
  reads only the current scope, this predates the fix, and no failure from
  it was produced; "isolated" in the code means the current scope.
- The repo tests use a manual child span in place of the real HTTP span.
  The reviewer exercised the real stdlib integration against 127.0.0.1
  locally, but that test is not in the repo.
- The Google Gen AI integration is never installed in these tests (the
  client is scripted), so real model spans are not exercised at all.
- `sdk_version` is returned by the scenarios but not asserted;
  `requirements.txt` pins sentry-sdk 3.1.0.
- An exception other than `ToolError` still propagates out of
  `execute_tool_calls`, as before; the fix only leaves the scope clean.
- Not proven: a production run after the fix, Sentry's UI rendering or
  self time, real upstreams, sampling other than 1.0, another SDK, or
  calling `execute_tool_calls` without an active root. **The fix is local
  and has not been deployed; production is not verified fixed.**

Mobile was tested in local Chromium, not on a physical phone, and pinch
was not automatically tested.
