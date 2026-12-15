# PatchTrace

PatchTrace reviews dependencies in a public GitHub repository and writes
an upgrade plan that can be checked span by span. A Gemini agent reads one
manifest, asks PyPI or npm what is current, asks OSV about advisories for
exact outdated versions, and writes the plan from those tool results.
Model calls and tool calls are spans in Sentry.

Live demo: https://patchtrace-production.up.railway.app/
Code: https://github.com/roxy4798/patchtrace

## Read this first: production and this branch are different

- **Production** runs `main` at commit
  `450eaa04ad33cd5b4d8e86e623966469340e5ed5`. Railway auto-deploys only
  `main`, and that deployment is being kept as it is.
- **This branch**, `fix/span-parenting-local`, carries the second fix
  described below, its regression tests, and this corrected documentation.
  That fix is verified **locally only**. It is not merged into `main`, it
  is not deployed, and no production run has verified it. The deployed
  trace still has seven tool spans with the wrong parent.

The first bug and the second bug also have different status. The first fix
(each run gets its own trace) is deployed and verified in production. The
second fix (parallel tool span parenting) is local only.

There is no login on the live demo, so a public run uses the owner's Gemini
free quota. The app runs one agent at a time with in-memory limits. The
quota or the free service can be unavailable, and the keys may be removed
after the challenge. Running it locally with your own keys is the reliable
route.

AI disclosure: this was built with substantial help from an AI assistant,
Muse, including much of the implementation, testing, trace analysis,
drafting, and the AI voiceover in the demo video. The owner handled the
accounts and entered the credentials in Railway Variables.

## What Sentry caught

Two runs shared one trace. Seven parallel tools had the wrong parent.
Sentry exposed both.

Three separate pieces of evidence. Do not mix their numbers.

**1. The historical locked pair.** One run per version on the same task,
not a benchmark. v1 took 7.641021013s and 28,277 total tokens. v2 took
4.700310946s and 8,029. v1 ran first, so caches may have helped v2, model
latency varied on its own, v1 had 9,783 cached input tokens, and cache
hits, de-duplication and retries were all zero. Both requests landed in
one Sentry trace, `c2e2dfb1c383436a917d22869d9908ae`, with a 5.15-minute
root duration that included about 296.68s of idle time. This
standard-library server had no framework integration and no code resetting
Sentry's propagation context between runs.

**2. The historical demo after the first fix.** Each run now opens an
isolation scope, calls `sentry_sdk.new_trace()`, and carries `app.run_id`.
One v2 demo on 14 December 2026 received trace
`b7c44f6607aa4c4796622030060ba7b9`, 4.801285982s, 33 spans, 8,046 tokens,
with the run ID matching the app response. This is the fix that is deployed
and verified in production.

**3. The current interface in production.** One recorded v2 run on
15 December 2026 (WIB), deployment commit
`450eaa04ad33cd5b4d8e86e623966469340e5ed5`: run
`c15ad94bca704464b12bde32781be1b2`, trace
`ed24d38c3335413d92129b77bbaf661e`, root 31.164181948s, 34 spans,
0 issues, 8,502 tokens, 12 tool calls with no failures. The four Sentry
model spans took 28.039s of the 31.164s root, about 90%, so most of that
one run was model latency. This run checked the deployed interface. It is
not part of the historical pair and not a benchmark.

Reading that trace span by span found the second bug: only 5 of its 12
tool spans are parented to the agent root. Seven parallel tools hang off a
sibling tool or a sibling's HTTP span, because `copy_context()` copies
ContextVar bindings, not objects, so every worker shared one Sentry Scope
object, and a span stores the active span on that object. A copied context
does **not** by itself keep parallel spans siblings; an earlier version of
this README said it did, and that was wrong. Durations, tokens, counters
and results are unaffected; the tree shape and nesting-derived values such
as self time are wrong for the parallel batches. Earlier v2 runs used the
same code path and should be assumed to share the defect.

**The second fix, on this branch, is local only.** Each worker forks its
own current scope with `sentry_sdk.new_scope()` inside its own thread
before executing its tool. The fork keeps the agent root active, but
starting and ending spans touches only that worker's copy. Local evidence:
6/6 real-SDK span-parenting tests; in the twelve-tool local reproduction,
12/12 tool spans are parented to the agent root and 12/12 child spans sit
under their own tool. Python 96 tests pass, mobile 35/35, motion-overlap
24/24, rapid stress 14/14.

Browser-forensics on the fixed copy is 100/102, not a full pass. The
early live failures came from running the test with the wrong virtual
environment (system Python without `google.genai` and `sentry_sdk`, so the
scripted live server answered HTTP 503 `not_configured`). The two remaining
camera checks use fixed waits shorter than flights stretched by VM stalls;
their end states were correct when measured by condition (968ms and
1,429ms). The UI bytes are unchanged by the span fix, which touches only
`patchtrace/agent.py`, `patchtrace/tracing.py`, and the new span-parenting
test.

Limits of the local tests, stated plainly:

- In the repository tests, each child is a manual span standing in for the
  HTTP client span. A separate local review exercised the real standard
  library HTTP integration against 127.0.0.1, but that test is not in the
  repository, and neither is a production HTTP check.
- Only the current Sentry scope is forked per worker. The isolation scope
  is still shared with the run thread, so HTTP breadcrumbs, the session,
  and the propagation-context object are common to the workers. Parenting
  reads only the current scope, this predates the fix, and no failure from
  it was produced.
- The Google Gen AI integration is not installed in the scripted tests
  (the model client is scripted), so real model spans are not exercised
  there.
- `sdk_version` is returned by the test scenarios but not asserted;
  `requirements.txt` pins sentry-sdk 3.1.0.
- An exception other than `ToolError` still propagates out of
  `execute_tool_calls`, as before; the fix only leaves the scope clean.
- Not proven by the local tests: a production run after the fix, Sentry's
  UI rendering or self time for the fixed tree, real upstreams, sampling
  other than 1.0, another SDK version, or calling `execute_tool_calls`
  without an active root.
- Mobile was tested in local Chromium, not on a physical phone, and pinch
  was not automatically tested.
- No real tool failed in the recorded runs, so the real Sentry error-span
  display is not tested. Conversations had no entry for the original pair.

Detail: [docs/span-parenting.md](docs/span-parenting.md),
[docs/span-fix-independent-review.md](docs/span-fix-independent-review.md)
(a same-model review, not independent human proof), and
[docs/data-card.md](docs/data-card.md).

In the production run Flask had 2 advisories, Werkzeug 14, and click had
none found in OSV for its exact version. Five dependencies were not
checked, so their status is unknown, not safe. The deterministic plan
check raised one warning: a lockfile claim about the whole repository
after reading one manifest.

The four Sentry screenshots used for the submission are the original
1920x959 JPEG browser captures, with no conversion or upscale. The master
demo video is native 1920x1080, 172.60 seconds, -17.11 LUFS, true peak -1.16 dBTP. Binary media
are not in this text branch.

## Run it

Python 3.10 or newer.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
export GEMINI_API_KEY=...
export SENTRY_DSN=...
.venv/bin/python app.py
```

Without keys the app still boots, says what is missing, and refuses to
simulate a run. `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`;
`PORT` defaults to `8000`. Secrets come from the environment only and are
never logged, returned, or written into a span.

Running this branch locally runs the locally tested span-parenting fix.
That still does not make it production-verified.

## How it works

Manual Gemini function calling: the model chooses the calls, the code
validates and runs them. Three tools, five allowlisted hosts.

- `fetch_manifest` reads a `requirements.txt` or `package.json` from a
  public GitHub repository, resolves the reference to a commit when it
  can, and records the manifest SHA-256.
- `lookup_package` reads PyPI or npm.
- `check_advisories` checks OSV for one exact version. Its states are
  `found`, `none_found` (never "safe"), and `not_checked`.

v1 runs tools one after another with no cache and sends most of each
response back to the model. v2 was a candidate set of changes prepared
before any real trace existed: in-run cache, de-duplication, limited
parallel calls, shorter tool results, one retry for a transient non-OSV
failure, and a model output limit. OSV had the same timeout and retry
policy in both.

Tracing has two layers: Sentry's official Google Gen AI integration for
model calls and token usage, and manual `invoke_agent` and `execute_tool`
spans for what only the app knows. Each run opens its own isolation scope
and calls `sentry_sdk.new_trace()` before the root span. On this branch,
each parallel worker also forks its own current scope before executing, as
described above; production `main` does not have that second change.
Recorded runs and a live run are kept apart in the interface, and recorded
mode never invents span positions, because span start offsets were not
saved.

Tool arguments come from a model, so they are treated as untrusted input:
one repository and manifest per run, exact host allowlist, size caps,
deadlines, at most eight dependencies and eight model steps, rate limits,
and an idempotency key so a lost connection does not spend quota twice.
The limiters and idempotency store are in memory in one process, so this
needs one replica and a restart forgets them.

## Limits

A small challenge demo. One manifest, eight dependencies, no lockfile,
installed tree, test suite or changelog. Private repositories and
transitive dependencies are out of scope. The model can still be wrong;
the plan check warns about claims the tools cannot support, and no
warnings would not prove a plan right. One run per version in the
historical pair is not a benchmark, and the later runs are separate
checks, not a general speed, cost, or reliability result.

Built with Sentry Agent Tracing and the Sentry Python SDK, Google Gemini
through the Google Gen AI SDK, and public data from GitHub, PyPI, npm and
OSV.dev.
