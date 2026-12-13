# PatchTrace

An upgrade plan you can audit, span by span.

PatchTrace reviews the dependencies of a public GitHub repository. A Gemini
agent reads one manifest, asks PyPI or npm what is current, asks OSV.dev what
is known to be vulnerable, and writes an upgrade order from those answers
only. Every model call and every tool call is a span in Sentry, so the plan
is never a black box.

It ships two harnesses for the same agent. **v1** is the honest first version:
calls one after another, no cache, and most of each registry response goes
back to the model. **v2** is a candidate set of changes prepared before any
real trace exists, to be tested against v1 with Sentry traces: duplicate
calls dropped, repeats cached inside a run, independent calls in parallel,
tool results trimmed to the fields the plan needs, one retry for a transient
failure, and a cap on model output. Same task, same prompt, same tools, same
timeouts. OSV alone has a shared policy in both harnesses, so it is not a v2
change: 5 seconds per attempt, at most 3 attempts, 0.5 then 1.0 second
backoff, and HTTP 429 is never retried anywhere. No real traced run has
happened yet, so whether v2 helps is still untested. No delay for show (the
only sleeps are retry backoffs), no planted errors, no artificial payloads.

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

53 tests, no outside network and no real keys. Fixtures live in the test files and nowhere
else. Covered: both manifest parsers and the eight dependency cap, repository
and path validation, the host allowlist, response size limits, result
trimming, cache, batch dedupe, real parallel execution, the single retry,
the timeout both harnesses share, the three advisory states, the requested,
de-duplicated and retry counters, `finish_reason`, rate limiting, secret
redaction, the endpoints with no keys connected, and the agent loop itself
with real Google Gen AI types and a scripted client. One test runs the real
`app.js` under Node, when Node is installed, to prove which idempotency key
the page sends after a lost connection, a 409, a proxy 502 or 504, a refresh,
and a final answer; `node tests/test_app_js.js` runs it on its own. Under
system Python the two SDK loop tests skip, because google-genai is not
installed there.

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
  server.py                     standard library HTTP server
  static/                       page, stylesheet, front end
scripts/run_before_after.py     the same task twice, once per harness
tests/                          53 tests
```

Endpoints: `GET /`, `GET /api/status`, `POST /api/run`, `GET /healthz`.

The model decides the calls. The prompt requires the manifest first, a
registry lookup for every dependency it returned, OSV advisories for every
dependency whose declared version is not the latest, and then a plan that
quotes exact versions, names its sources, and writes "not checked" instead
of filling a gap. The loop stops after eight model steps.

Three tools, four hosts:

| Tool | Host | What it returns |
|---|---|---|
| `fetch_manifest` | `raw.githubusercontent.com` | Parsed dependencies, at most eight, with truncation and skipped entries stated |
| `lookup_package` | `pypi.org` or `registry.npmjs.org` | Latest published version and registry metadata |
| `check_advisories` | `api.osv.dev` | Advisories for one exact version, with fixed versions where OSV knows them |

`HEAD` is used as the Git reference, so GitHub resolves the default branch
and nobody has to guess a branch name.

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
- Hosts are an exact allowlist of four. Scheme is always https, with no
  credentials, no custom ports and no fragments. Redirects may only stay on
  the list, and the final URL is checked again.
- Repository, path, package and version strings must match narrow patterns
  before they are put in a URL. Only `requirements.txt` and `package.json`
  are readable, by relative path.
- Every upstream request has a timeout and a hard size cap: 256 KB for a
  manifest, 8 MB for a registry document, 1 MB for OSV. Tool results handed
  to the model have their own ceilings.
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
they do not stop it. Do not share the URL before the locked runs are done, and
remove the key afterwards. The owner chose one Railway Free service for the
locked runs; nothing is deployed yet, and the operator's deployment notes
are not part of this repository.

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
  traced back to a source or to the model.
- Verification so far: the full test suite, SDK API checks against the
  installed packages, live manifest and PyPI tool calls, and the unconnected
  server. An OSV request from the development machine timed out on
  2026-12-13. It was repeated once in the credential-free audit, through
  PatchTrace's own tool code, for Flask 2.3.3, and timed out again after
  15.169 seconds with no HTTP status. That package is `not_checked`. It says
  nothing about whether OSV knows an advisory for that version, and it is not
  evidence that the version is safe or free of vulnerabilities. Why OSV did
  not answer from that machine is not established. The locked protocol
  records that timeout and forbids another
  direct probe before the runs. No end to end traced run has been made yet
  because no Gemini key or Sentry DSN was available while building this.
  Treat the first real run as the real test, and read its trace before
  believing any number.

## Credits

Built with [Sentry](https://sentry.io) Agent Tracing and the Sentry Python
SDK, [Google Gemini](https://ai.google.dev) through the Google Gen AI SDK,
and public data from [GitHub](https://github.com), [PyPI](https://pypi.org),
[npm](https://www.npmjs.com) and [OSV.dev](https://osv.dev). Please be gentle
with those registries: the caps in this project exist for a reason.
