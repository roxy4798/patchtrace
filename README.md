# PatchTrace

An upgrade plan you can audit, span by span.

PatchTrace reviews the dependencies of a public GitHub repository. A Gemini
agent reads one manifest, asks PyPI or npm what is current, asks OSV.dev what
is known to be vulnerable, and writes an upgrade order from those answers
only. Model calls and executed tool calls are spans in Sentry, so the plan
can be checked against the run that produced it.

It ships two harnesses for the same agent. **v1** is the honest first version:
calls one after another, no cache, and most of each registry response goes
back to the model. **v2** is a candidate set of changes prepared before any
real trace existed, then tested against v1 with Sentry traces: duplicate
calls dropped, repeats cached inside a run, independent calls in parallel,
tool results trimmed to the fields the plan needs, one retry for a transient
failure, and a cap on model output. Same task, same prompt, same tools, same
timeouts. OSV alone has a shared policy in both harnesses, so it is not a v2
change: 5 seconds per attempt, at most 3 attempts, 0.5 then 1.0 second
backoff, and HTTP 429 is never retried anywhere. No delay for show (the
only sleeps are retry backoffs), no planted errors, no artificial payloads.

Live demo: https://patchtrace-production.up.railway.app/

One state note, so this file never claims more than the service does. Before
this release, the deployed service was the trace boundary fix commit
`3f6688b227938c0be167a314d6998824fdbabfd3`; on 2026-12-15 that commit was
read back as both the GitHub `main` head and Railway's active deployment.
This source adds the bounded execution, manifest provenance, plan check,
trace id in the response, deployment commit on the status endpoint, and
the dark Agent Forensics Studio interface described below. The historical
runs were not measured under those limits, and their numbers are unchanged.
When this release was prepared on 2026-12-15, a real live Gemini run
through this new interface had not been tested, and the historical runs
and historical video used the original interface, not this one.

There is no login, so a public run uses the owner's Gemini free quota. The
app runs one agent at a time, with in-memory limits of 6 runs per 10 minutes
per client address and 12 runs per hour in total. The quota or free service
can still be unavailable, and the keys may be removed after the challenge.
Running it locally with your own keys is the reliable route.

AI disclosure: this was built with substantial help from an AI coding
assistant, Muse, including much of the implementation, testing, trace
analysis, and drafting. The owner handled the accounts and entered the
credentials in Railway Variables.

With no keys set, the real application says "not connected" and refuses to
simulate a run, which is the correct behaviour for a project about evidence.

## Run it

Python 3.10 or newer. The server, tools, parsers and tests are standard
library only; two packages are needed for a real, traced run.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt

export GEMINI_API_KEY=...     # Google Gemini
export SENTRY_DSN=...         # Sentry project DSN
.venv/bin/python app.py       # http://0.0.0.0:8000
```

Without any keys, and even without the two packages, `python3 app.py` still
boots, serves the page, reports what is missing, and answers a run request
with HTTP 503 and a plain explanation.

### Environment

| Variable | Required | Meaning |
|---|---|---|
| `GEMINI_API_KEY` | for a run | Google Gemini API key |
| `SENTRY_DSN` | for traces | Sentry DSN |
| `GEMINI_MODEL` | no | Model name, defaults to `gemini-3.5-flash-lite` |
| `PORT` | no | HTTP port, defaults to `8000` |

That is the whole list. PatchTrace reads the process environment only. It
does not load `.env` files (`.env.example` is a list of names), and neither
secret is ever logged, returned by an endpoint, or written into a span.

### The before and after runs

The locked experiment is one run at a time
through the web page or `POST /api/run`: v1 alone, confirm its trace in
Sentry, then v2 alone on the same task. The page form does not start on the
locked task, so set the repository and manifest fields first. The locked task
is `RecursiveDeveloper/python_securitychecker_api-lab` at
`app/requirements.txt`, verified on 2026-12-13: eight pinned Python
dependencies, none truncated. No warm-up and no quiet second attempt, because
re-rolling would turn the traces into a story we chose.

The locked pair ran once per harness on 2026-12-13. In Sentry, v1 took
7.641021013 seconds and 28,277 total tokens. v2 took 4.700310946 seconds and
8,029 total tokens. That is one run each, not a benchmark. v1 ran first, so
provider or CDN caches may have helped v2, model latency varied, v1 had
9,783 cached input tokens, and cache hits, de-duplication, and retries were
all zero. Core facts checked by hand were 8/8 per field in both plans, but
v2 made one unsupported changelog claim about click. The first two runs also
shared one Sentry trace because this standard-library server never reset the
propagation context. Each run now opens an isolation scope, calls
`sentry_sdk.new_trace()`, and carries `app.run_id`. One recorded v2 demo on
2026-12-14 WIB received a new trace with the same run ID as the app response.
No real tool failed, so the real Sentry error span display is not tested.

`scripts/run_before_after.py` also exists, but it is not that route. It runs
v1 and v2 back to back in one process with no pause to confirm the v1 trace,
so it could spend v2 quota into an unknown tracing problem. It writes
`runs/before-after.json`, keeping a finished run beside a later failure.

Either way, the run response holds the local evidence fields:
`tool_calls_requested`, `tool_calls` (calls that reached execution, cache
hits included), `tool_calls_deduped`, `tool_failures`, `tool_cache_hits`,
`tool_retries` as a total for the whole run, model steps, each step's
`finish_reason` and the token counts Gemini reported, and wall time. The
counters are also on the `invoke_agent` span. Span timing and per-call token
usage should be read back from Sentry before any number is published. Filter
on `invoke_agent PatchTrace` and split by `app.harness`.

### Tests

```bash
python3 -m unittest discover -s tests -v        # standard library
.venv/bin/python -m unittest discover -s tests -v   # plus the SDK loop tests
```

90 Python tests, no outside network and no real keys. Fixtures live in the test files and nowhere
else. Covered: both manifest parsers and the eight dependency cap, repository
and path validation, the host allowlist, response size limits, result
trimming, cache, batch dedupe, real parallel execution, the single retry,
the timeout both harnesses share, the three advisory states, the requested,
de-duplicated and retry counters, `finish_reason`, rate limiting, secret
redaction, the endpoints with no keys connected, and the agent loop itself
with real Google Gen AI types and a scripted client. One test runs the real
`run-client.js` under Node, when Node is installed, to prove which idempotency key
the page sends after a lost connection, a 409, a proxy 502 or 504, a refresh,
and a final answer; `node tests/test_app_js.js` runs it on its own. Six
trace boundary tests use the real Sentry SDK offline: separate request
threads, two runs on one thread, session grouping without a leak, concurrent
function calls, a failed run, and the real server's single slot and
idempotent replay, and that the response names the trace id the SDK
actually used. Eighteen remediation tests cover the model timeout on every
call, the whole-run deadline, the tool call ceiling, a dripping upstream
body, commit resolving and its unpinned fallback, the plan check (including
Flask not claiming the Flask-Cors row), the deployment commit, the evidence
generator, and a clean SIGTERM stop. Under system Python, tests that
need the SDKs skip. Eight integration tests run the real HTTP server:
Studio routes and the static allowlist (path traversal spellings are
404), the content security policy, the no-credentials refusal, weird
inputs, and a full run with a scripted model and stub tools injected
only in the test process (`tests/integration_server.py`; there is no
environment flag or production path for it) — new response fields,
counter consistency, duplicate-key replay, 422 mismatch, 409 while
running, and the rate limit. Five adversarial tests cover secret-shaped
and very long manifest or upstream text in the new response fields,
similar npm names, and every part of the SDK token total.

Browser suites, local Chromium, one at a time:

```bash
node tests/browser-forensics.mjs      # functional browser suite
node tests/motion-continuity.mjs
node tests/motion-adversarial.mjs
node tests/motion-overlap.mjs
node tests/motion-review-probe.mjs
node tests/visual-stability.mjs
node tests/visual-stability-edges.mjs
node tests/rc-rapid-stress.mjs        # repeated rapid clicks and interruptions
node tests/mobile.mjs                 # adaptive mobile/tablet, touch, breakpoint state
```

Recorded results for the approved desktop candidate were Python 90 OK,
browser 102/102, motion-overlap audit 24/24 (1440: 6257 frames, 1920:
6102, reduced motion: 795), motion-continuity 9/9
(1372 frames), motion-adversarial 9/9, the all-text review probe at 7302
frames and 99 phases with no overlap and nothing read through a card,
visual-stability 8/8 (1743 frames), and its edges 11/11. The rapid stress
suite passed 14/14 in three full consecutive runs, not once: 6584/6710,
6547/6702 and 6568/6703 sampled frames at 1920/1440, each run with no
all-text overlap, no text through a translucent card, at least 3 clear
canvas texts in every sampled frame, the focused wire never lost, and no
page errors. Below 1280px a separate adaptive layout (same state, data
and evidence functions, not a shrunk canvas) passed its own suite 35/35:
320, 360, 375, 390, 430, 768 and 1024px with no horizontal overflow or
sampled text overlap, touch investigation, bottom sheets, trace, tokens,
graph zoom and pan, landscape, reduced motion, the live form opened but
never submitted, and the same case and mode carried across the
breakpoint. The 1920x1080 desktop screenshot after the mobile layer is
byte-identical to the approved desktop candidate. Every suite above was
then rerun once on the final code with the mobile layer (15 Dec 2026):
Python 90 OK, browser 102/102, motion-overlap 24/24 (1440: 5011 frames,
1920: 4904, reduced motion: 794), motion-continuity 9/9 (1367 frames),
motion-adversarial 9/9, the all-text probe at 7255 frames and 99 phases
with no overlap, visual-stability 8/8 (1752 frames), edges 11/11, rapid
stress 14/14 (6551/6711 frames at 1920/1440), and mobile 35/35. Before
deployment the rapid suite ran twice more on the same final code bytes,
14/14 both times (6507/6657 and 6530/6693 frames at 1920/1440), and the
Python and mobile suites passed again. The first browser run that
night was 98/102: two fixed test waits (a presentation flight and the
scripted run) expired on a busy VM; the waits now wait for the condition
itself, assertions unchanged, and the suite passed 102/102. A scripted
run is not a Gemini run, and a real live Gemini run through this interface
is still untested. The historical demo video shows the original interface;
it must not be presented as this new interface in use during those runs.

## The interface: recorded runs and a live server, kept apart

The page is one dark workspace with two modes that never share data.
**Recorded** shows the three saved runs (the locked v1/v2 pair of
2026-12-13 and the demo of 2026-12-14) from one source file,
`patchtrace/static/data.js`, plus the plan-check warnings for those plans
with their source named in the code. **Live** starts empty from this
server's real `GET /api/status`; nothing is drawn until a real
`POST /api/run` answers, and without credentials the server's 503 refusal
is shown word for word. One state drives the evidence canvas, dossier and status bar in the dark
Agent Forensics Studio: a five-second overview first, then investigation of
one dependency, then optional deep engineering detail.

The canvas is logical order and relationships, never a timeline. Recorded
span positions were not saved, and live durations are lengths with no
start offset, so no position is drawn in either mode. Edges are step
order, which step requested a call, and which dependency a call was
about; there is no package-to-package relationship, severity or risk
score in the data, so none is shown.

To make a live canvas possible the run response gained fields, added
without changing any old one:

- `steps[].duration_seconds` — each model call measured in the server
  process around the SDK call.
- `execution.tool_calls[]` — one record per call that reached execution
  (cache hits included, v2 batch duplicates not, matching the
  `tool_calls` counter): tool, requesting step, subject, plain arguments,
  status, error code, cache hit, measured duration, and an allowlisted
  result summary (source, versions, advisory status and count; never a
  registry payload).
- `execution.dependencies[]` — the manifest entries with the registry
  latest and the OSV answer from this run's own tool facts. A lookup or
  check that failed or was never made stays null / `not_checked`.
- `execution.ecosystem`, `execution.manifest` (found, truncated,
  skipped), `execution.sources`, and a `note` stating that durations are
  lengths, parallel calls keep request order, and no start offset exists.

The plan is never a source for these fields. The client waits 270
seconds for a run — the server's 240 second deadline plus 30 for its
answer — and "Stop waiting" only stops the page: the server may keep
running, so a timeout, a cancel, a lost connection, a 409 and any 5xx
without this server's run id all keep the idempotency key, and resending
the same fields returns that run instead of starting another. A refresh
in the same tab restores the kept fields and says the outcome is unknown.

Static files are an exact allowlist in `server.py` (page, stylesheet,
scripts, recorded data, two local Geist fonts), never a directory join
with the request path. The content security policy allows same-origin
scripts, fonts and API calls only; inline styles are allowed because the
canvas positions cases with style attributes, inline script is not, and
the page has none. Every API and recorded value is escaped before it
reaches the DOM.

## How it works

```
app.py                          entry point
patchtrace/
  config.py                     four environment variables, nothing more
  security.py                   validation, allowlisted HTTP, rate limit, redaction
  manifests.py                  requirements.txt and package.json readers
  tools.py                      three tools, and v1/v2 result shaping
  tracing.py                    Sentry integration plus manual spans
  agent.py                      manual Gemini function-calling loop
  plan_check.py                 deterministic plan against tool facts check
  server.py                     standard library HTTP server
  static/                       Studio page, stylesheet, front end, recorded data, fonts
scripts/run_before_after.py     the same task twice, once per harness
scripts/evidence_doc.py         evidence Markdown from saved response JSON
tests/                          90 Python tests + browser suites
```

Endpoints: `GET /`, `GET /api/status`, `POST /api/run`, `GET /healthz`.
The status also names the deployment commit when Railway provides
`RAILWAY_GIT_COMMIT_SHA` (GitHub-triggered deploys only), and null
otherwise. That is the platform's statement, not a hash computed by the
app. A run response carries `sentry_trace_id` when Sentry was connected,
so a response and its trace no longer have to be matched by timestamp.
`scripts/evidence_doc.py` turns saved response JSON into evidence Markdown
with each file's SHA-256; span and dashboard numbers still have to be read
from Sentry by a person, because this project holds no Sentry API token.

The model decides the calls. The prompt requires the manifest first, a
registry lookup for every dependency it returned, OSV advisories for every
dependency whose declared version is not the latest, and then a plan that
quotes exact versions, names its sources, and writes "not checked" instead
of filling a gap. The loop stops after eight model steps.

Three tools, five hosts:

| Tool | Host | What it returns |
|---|---|---|
| `fetch_manifest` | `raw.githubusercontent.com` | Parsed dependencies, at most eight, with truncation and skipped entries stated |
| `lookup_package` | `pypi.org` or `registry.npmjs.org` | Latest published version and registry metadata |
| `check_advisories` | `api.osv.dev` | Advisories for one exact version, with fixed versions where OSV knows them |

`HEAD` is the requested reference, so nobody has to guess a branch name,
but HEAD moves. The manifest tool first resolves it to one commit through
`api.github.com` (one short attempt, both harnesses) and reads the file at
that commit. If resolving fails, for example on the unauthenticated GitHub
rate limit, the run still works at HEAD and says it was not pinned. Either
way the response and the root span carry the commit when there is one, the
SHA-256 and byte count of the exact manifest bytes, and when they were
fetched.

An OSV check has exactly three states, and `advisory_status` says which:
`found` when OSV answered with advisories, `none_found` when OSV answered and
knows no advisory for that exact version (never "safe"), and `not_checked`
when the call failed or timed out, with no count at all. A timeout is not a
zero. Both harnesses wait 15 seconds for the other upstreams and share the
OSV policy above; timeouts are not one of the v2 changes.

## Tracing

Two layers, both from Sentry's Python documentation.

1. **The official Google Gen AI integration** instruments
   `models.generate_content`, so each model call arrives as a
   `chat {model}` span with prompt, tool definitions, tool calls, model and
   token usage. PatchTrace passes function declarations rather than Python
   functions, so the integration does not also wrap the tools.
   <https://docs.sentry.io/platforms/python/agent-tracing/google-genai/>
2. **Manual spans** for what only the application knows: one
   `invoke_agent PatchTrace` span per run and one `execute_tool {name}` child
   per tool execution.
   <https://docs.sentry.io/platforms/python/agent-tracing/manual-instrumentation/>

```text
invoke_agent PatchTrace                 gen_ai.invoke_agent
├── chat {model}                        from the Google Gen AI integration
├── execute_tool fetch_manifest         gen_ai.execute_tool
├── chat {model}
├── execute_tool lookup_package  ×n
├── execute_tool check_advisories ×n
└── chat {model}
```

Model spans end before tools start, so model and tool spans are siblings and
model latency never hides a slow registry. Attributes are set when a span
starts where sampling needs them: `gen_ai.operation.name`,
`gen_ai.provider.name` (`gcp.gemini`, the same value the integration writes),
`gen_ai.request.model`, `gen_ai.agent.name`, `gen_ai.tool.name`, plus
`app.harness`, repository, manifest path, dependency count, and the run
counters: `app.tool_calls`, `app.tool_calls_requested`,
`app.tool_calls_deduped`, `app.tool_failures`, `app.tool_cache_hits`,
`app.tool_retries` and `app.model_steps`. Retries are a run total, not a per
span attribute, because parallel calls share the runner. A de-duplicated call
has no tool span; a cache hit does. Complex values are JSON strings, because
span attributes
only accept primitives. A failed tool sets span status `error`, a
low-cardinality `error.type` such as `http_404` or `timeout`, and a redacted
message.

Parallel tool calls run inside a copied context, so their spans stay siblings
under `invoke_agent` instead of floating into traces of their own.

Each run opens its own isolation scope and calls `sentry_sdk.new_trace()`
before the `invoke_agent` span. This standard-library server has no framework
integration to reset the propagation context per request, and without that
explicit boundary every run in one process shares a trace id. The root span
also carries `app.run_id`: on the server that is the run guard's id, the same
value the HTTP response returns; a command-line or direct run makes one id in
`run_agent` and returns it in the result.

Conversation grouping uses the browser's own session id when there is one.
The command line script has no session, so it omits the id rather than
deriving one from a trace, which is what Sentry's documentation asks for. In
sentry-sdk 3.1.0 the setter lives at `sentry_sdk.ai.set_conversation_id`, so
it is looked up with `getattr` and skipped if a future SDK moves it.

`traces_sample_rate` is `1.0` and `data_collection` enables Gen AI inputs and
outputs, because this is a small demonstration agent whose prompts contain a
public repository name and public registry data. A production service with
private prompts should sample lower and think harder about that setting.

Versions used and checked as installed: `sentry-sdk==3.1.0` and
`google-genai==3.9.0`. Function calling is manual, with automatic function
calling disabled. The model's own candidate content is kept verbatim in the
history, because Gemini 3 thought signatures live there, and results go back
as function response parts in a `role="user"` content.

## Security

Tool arguments come from a model, so they are untrusted input, exactly like
form fields.

- A run is bound to one repository and one manifest. `fetch_manifest` refuses
  anything else, and package tools only accept names that were in that
  manifest, in that ecosystem, after the manifest was fetched, and an
  advisory check only accepts that entry's exact `check_version`.
- Hosts are an exact allowlist of five. Scheme is always https, with no
  credentials, no custom ports and no fragments. Redirects may only stay on
  the list, and the final URL is checked again.
- Repository, path, package and version strings must match narrow patterns
  before they are put in a URL. Only `requirements.txt` and `package.json`
  are readable, by relative path.
- Every upstream request has one deadline for connect plus body together,
  not one per socket operation, and a hard size cap: 256 KB for a manifest,
  8 MB for a registry document, 1 MB for OSV. Tool results handed to the
  model have their own ceilings. The model call has a 60 second timeout
  (the SDK sets none of its own), one run has a 240 second cooperative
  deadline checked before every model call and tool batch with each call's
  timeout shrunk to what is left, and a run may ask for at most 40 tool
  calls. A hung call can therefore no longer hold the only run slot until a
  restart; a legitimately slow run can hit the deadline and gets a named
  error instead. None of this is a hard kill of a thread.
- At most eight dependencies and eight model steps per run. The run endpoint
  takes JSON only, at most 8 KB, allows six runs per ten minutes per client
  address and twelve an hour in total, and runs one agent at a time. A caller
  that sends an `Idempotency-Key` (the page does, one per run the person meant
  to start) gets that run's remembered outcome for an hour instead of a
  second run, including when the run failed after quota may have been spent.
  The page keeps its key and fields in `sessionStorage` while the outcome is
  unknown, a lost connection, a 409, or a 5xx with no run id from this server
  such as a proxy 502 or 504, so a refresh in the same tab and a retry with
  the same fields ask for that run instead of starting another one. Only a
  clear final answer from the server drops the key. The store is in memory
  and bounded, so this needs one replica and a restart forgets it.
- Upstream error bodies are never echoed. Secrets and secret shaped strings
  are scrubbed from anything that could reach a log, a span, a response or
  the local summary. Logs hold method and path only.
- The page is served with a strict content security policy, and model output
  is escaped before a small Markdown reader touches it.

Two honest caveats. The limiters and the idempotency store are in memory, the
per-address limiter is keyed by socket address, so behind a proxy visitors
may share one bucket, and a restart clears all of it. And a public deployment
with no login spends the owner's model quota: the limits above slow that down,
they do not stop it. The live demo is one Railway Free service with one
replica. Its keys may be removed after the challenge. The operator's
deployment notes are not part of this repository.

## Limits

- One manifest, eight dependencies, no lockfile, no installed tree, no test
  suite, no changelog. A suggestion is a starting point for a maintainer, not
  a promise that an upgrade is safe.
- `check_version` is the first plain version written in a declaration. For a
  range such as `>=6.1,<6.2` that is the floor, not necessarily what is
  installed anywhere. Unpinned entries get a lookup and no advisory check.
- Private repositories, other ecosystems, `pyproject.toml`, and transitive
  dependencies are out of scope.
- Advisory lists are capped for context size, and the result says how many
  were shown next to the real count.
- The model can still be wrong. That is rather the point of tracing it: the
  trace shows which tool said what, so a wrong sentence in the plan can be
  traced back to a source or to the model. A finished plan is also checked
  deterministically against its own run's tool facts: dependencies named,
  versions on each table row, advisory ids shown, source hosts, and a few
  claim shapes no tool can support, such as changelog contents or a
  lockfile verdict about the whole repository. Warnings ride in the
  response as `plan_check` and a count on the root span. Nothing is
  rewritten, and no warnings is not proof the plan is right. The check is
  in the response and shown in the Studio dossier and trace view.
- Verification so far: 90 Python tests and the local browser suites named above, the locked v1 and v2 pair on Railway
  with real Sentry traces, a hand check of both plans against GitHub, PyPI,
  and OSV, and one recorded v2 demo after the trace boundary fix. That is a
  small amount of real use. It does not prove general speed, cost, or
  reliability. No real tool failed, so the real Sentry error span display is
  not tested. Railway can close an HTTP request after 5 minutes with no data
  transferred. The 240 second run deadline is meant to answer before that,
  but it has only been tested locally with a scripted model, and what the
  browser would see at the platform limit is still not tested. The kept
  idempotency key is the recovery path while the same process is still
  alive; a restart forgets it, and no persistent store was added for this
  demo.
- Desktop (1280px and up) was frame-tested at 1440x900 and 1920x1080.
  Below that, an adaptive mobile and tablet layout shares the same state
  and evidence: a vertical case rail, one-case lineage, bottom sheets,
  trace and token views, and an optional fullscreen graph. It was tested
  in local Chromium at 320 to 1024px, touch, landscape and reduced
  motion, not on physical phones or every browser, and the desktop
  camera choreography (pan, semantic-zoom flights, the presentation
  walk over the canvas) stays a desktop interaction; mobile keeps the
  same evidence in its own forms.
- This is a challenge demo, not a production service. There is no login,
  database, queue, scheduler, or external monitoring. State lives in one
  process, and a restart clears the limiters and idempotency store.

## Credits

Built with [Sentry](https://sentry.io) Agent Tracing and the Sentry Python
SDK, [Google Gemini](https://ai.google.dev) through the Google Gen AI SDK,
and public data from [GitHub](https://github.com), [PyPI](https://pypi.org),
[npm](https://www.npmjs.com) and [OSV.dev](https://osv.dev). Please be gentle
with those registries: the caps in this project exist for a reason.
