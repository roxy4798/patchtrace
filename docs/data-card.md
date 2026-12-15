# PatchTrace data card

Two runs shared one trace. Seven parallel tools had the wrong parent.
Sentry exposed both.

Three different pieces of evidence. They are not one experiment and their
numbers must not be mixed. The first fix is deployed and verified in
production. The second fix is on the separate branch `fix/span-parenting-local`,
verified local only, with no production numbers. Production stays on
`main` at `450eaa04ad33cd5b4d8e86e623966469340e5ed5`.

## 1. Historical locked pair, 13 December 2026

Same task, model, prompt, order and stopping rules. One run per version,
not a benchmark.

| Measure (Sentry spans) | v1 | v2 |
| --- | ---: | ---: |
| `invoke_agent` duration | 7.641021013s | 4.700310946s |
| Model calls | 4 | 4 |
| Tool calls requested / executed | 12 / 12 | 12 / 12 |
| Input tokens | 27,283 | 7,062 |
| Output tokens | 994 | 967 |
| Total tokens | **28,277** | **8,029** |
| Sum of displayed model-span costs | $0.008031 | $0.004534 |
| Tool failures, cache hits, deduped, retries | 0 each | 0 each |

Both requests landed in one trace,
`c2e2dfb1c383436a917d22869d9908ae`. Sentry showed a 5.15-minute root
duration: 309.021s from the start of v1 to the end of v2, including about
296.68s when the server was idle. That is not agent latency. The dashboard
for the pair showed 36,306 tokens and an Estimated Cost of $0.0126.

Confounds: v1 always ran first, so provider or CDN caches and warm
connections may have helped v2 (some v2 lookups took about 31 to 44ms,
v1 lookups went up to 283.48ms). Model latency varied on its own: the
first call had identical token counts and took 933.19ms in v1, 451.92ms
in v2. v1 had 9,783 cached input tokens on its last step. Cache,
de-duplication and retries were zero, so this pair does not show they
helped. v2 was prepared before any real trace existed; it was not designed
by reading the v1 trace.

## 2. Historical demo after the trace fix, 14 December 2026

One v2 run on the same repository and manifest, to check the real path
after each run got an isolation scope, `sentry_sdk.new_trace()`, and
`app.run_id`.

- Trace `b7c44f6607aa4c4796622030060ba7b9`, root 4.801285982s, 33 spans,
  0 issues
- `app.run_id` `fedd37a8be074269b50b0e86d3737358`, matching the app response
- 8 dependencies, 4 model steps, 12 tool calls, 0 failures, cache hits,
  deduped calls or retries
- Model input/output tokens: 839/38, 1273/203, 2018/109, 2932/634
- Total **8,046 tokens**

This verifies the integration path that was used. It is not a benchmark
and not proof of every scenario.

## 3. Current interface in production, 15 December 2026 (WIB)

One recorded v2 run through the deployed interface. A separate check,
not part of the historical pair and not a benchmark.

- Production: https://patchtrace-production.up.railway.app/
- Deployment commit `450eaa04ad33cd5b4d8e86e623966469340e5ed5`
- Run `c15ad94bca704464b12bde32781be1b2`
- Sentry trace `ed24d38c3335413d92129b77bbaf661e`
- Model `gemini-3.5-flash-lite`, root span 31.164181948s, 34 spans, 0 issues
- 4 model calls: 7,533 prompt + 969 output = **8,502 tokens**;
  model cost $0.004682 (dashboard showed $0.00468)
- The four Sentry model spans took 8.981s, 8.865s, 8.064s and 2.129s,
  28.039s of the 31.164s root (about 90%; app timing total 28.040s), so
  most of this one run was model latency
- 12 tool calls, 0 failures, cache hits, retries or deduped calls
- 8 dependencies. Flask: 2 advisories. Werkzeug: 14. click: none found in
  OSV for the exact version. Five were not checked, so their status is
  unknown, not safe.
- Plan check: 1 warning. The plan made a lockfile claim about the whole
  repository after reading one manifest.
- Span parenting in this trace: only **5 of 12** tool spans are parented
  to the agent root. Seven parallel tools have the wrong parent: two under
  the Flask lookup tool span, five under HTTP client spans belonging to
  other tools. Durations, tokens, counters, results and the run ID are
  unaffected; the tree shape and nesting-derived values such as self time
  cannot be trusted for the parallel batches. Earlier v2 runs used the
  same code path, so their parallel batches should be assumed to have the
  same defect unless read span by span.
- Manifest: `RecursiveDeveloper/python_securitychecker_api-lab`,
  `app/requirements.txt`, commit `1d2b551d9b9862cac2fe893917c1ec6bf98d8a8d`,
  SHA-256 `be0179781bafabf2b2a84f29eba77b77f3739597d42d65dfac0cd3bf82f326f0`

## Local span-parenting fix, no production numbers

Not a fourth run and not a fourth set of production figures. The cause was
`copy_context()` copying ContextVar bindings, not objects, so parallel
workers shared one Sentry Scope. Each worker now forks its own current
scope with `sentry_sdk.new_scope()` before executing.

- 6/6 span-parenting tests with the real sentry-sdk 3.1.0, scripted model
  and stub tools. Twelve-tool reproduction: 12/12 tool spans parented to
  the agent root, 12/12 child spans under their own tool. The repo tests
  use manual children in place of real HTTP client spans.
- Python 96 tests OK, mobile 35/35, overlap 24/24, rapid stress 14/14.
- Browser-forensics on the fixed copy is 100/102, not a full pass. The
  early live failures came from running the test with the wrong virtual
  environment (system Python without `google.genai` and `sentry_sdk`, so the
  scripted live server answered HTTP 503 `not_configured`). The two remaining
  camera checks use fixed waits shorter than flights stretched by VM stalls;
  their end states were correct when measured by condition (968ms and
  1,429ms). The UI bytes are unchanged by the span fix, which touches only
  `patchtrace/agent.py`, `patchtrace/tracing.py`, and the new span-parenting
  test.
- Not merged into `main`, not deployed, and not verified by a production
  run. Railway auto-deploys only `main`.
- Screenshots: four original 1920x959 JPEG Sentry browser captures, no
  conversion or upscale. Master video: native 1920x1080, 172.60s,
  -17.11 LUFS, true peak -1.16 dBTP, with a caption saying the second fix was tested locally,
  not in production. Binary media are not in the text branch.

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

## Limits that apply to all three

No real tool failed, so the real Sentry error-span display is not tested.
Conversations had no entry for the original pair. Costs are Sentry
displayed or estimated costs, not a bill. One manifest, at most eight
dependencies, no lockfile, installed tree, test run or changelog.
