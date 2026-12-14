"use strict";
/* The real patchtrace/static/run-client.js (the live run client app.js
   uses), run in Node against fake fetch and sessionStorage. No network,
   no server, no keys: this proves which Idempotency-Key the page sends
   next and how each outcome is classified, nothing about a real proxy.

     node tests/test_app_js.js
*/
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = fs.readFileSync(
  path.join(__dirname, "..", "patchtrace", "static", "run-client.js"), "utf8");
const sandbox = { console, AbortController, setTimeout, clearTimeout };
vm.runInNewContext(SRC, sandbox, { filename: "run-client.js" });
const { create, CLIENT_TIMEOUT_MS } = sandbox.PatchTraceRunClient;
assert.equal(CLIENT_TIMEOUT_MS, 270000); // 240s server deadline + 30s margin

const FIELDS = { repo: "example/project", manifest_path: "app/requirements.txt",
                 harness: "v1", session_id: "session-1234567890" };
function makeStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null),
           setItem: (k, v) => map.set(k, String(v)),
           removeItem: (k) => map.delete(k) };
}
function page({ storage, keys, answers, timeoutMs }) {
  const sent = [];
  const client = create({
    storage, timeoutMs,
    newKey: () => "test-uuid-" + String(++keys.n).padStart(6, "0"),
    async fetch(url, options) {
      assert.equal(url, "/api/run");
      sent.push({ key: options.headers["Idempotency-Key"], body: options.body });
      const answer = answers.shift();
      assert.ok(answer !== undefined, "more runs sent than scripted");
      if (answer instanceof Error) throw answer;
      if (typeof answer === "function") return answer(options);
      return answer;
    },
  });
  return { client, sent };
}
const json = (status, data, headers = {}) => ({
  ok: status >= 200 && status < 300, status, json: async () => data,
  headers: { get: (k) => headers[k] || null } });
const html = (status) => ({ ok: false, status, headers: { get: () => null },
  json: async () => { throw new SyntaxError("not JSON"); } });
const RUN = { run_id: "0123456789abcdef", plan_markdown: "x", repo: "example/project",
  manifest_path: "app/requirements.txt", model: "m", steps: [{ step: 1 }],
  execution: { dependencies: [], tool_calls: [] } };
const finished = () => json(200, RUN);
const hang = (options) => new Promise((_, reject) =>
  options.signal.addEventListener("abort", () => reject(new Error("AbortError"))));
function scenario(answers, timeoutMs) {
  const state = { storage: makeStorage(), keys: { n: 0 }, answers, timeoutMs };
  return { state, ...page(state) };
}

(async () => {
  /* Unknown outcomes keep the key: the retry asks for that same run. */
  for (const [name, first, kind] of [
    ["network_reject", new TypeError("fetch failed"), "unknown"],
    ["409_in_progress", json(409, { code: "run_in_progress", run_id: "0123456789abcdef",
                                    error: "A run is already in progress." }), "in_progress"],
    ["edge_502_html", html(502), "unknown"],
    ["edge_504_html", html(504), "unknown"],
    ["edge_502_json_no_run_id", json(502, { error: "Bad Gateway" }), "unknown"],
    ["edge_503_html", html(503), "unknown"],
    ["ok_without_run_id", json(200, { hello: 1 }), "unknown"],
  ]) {
    const { client, sent } = scenario([first, finished()]);
    assert.equal((await client.submit(FIELDS)).kind, kind, name);
    assert.equal((await client.submit(FIELDS)).kind, "success", name);
    assert.equal(sent[1].key, sent[0].key, name);
    assert.equal(sent[1].body, sent[0].body, name);
    console.log(name + " keys_same=true");
  }

  /* Clear final answers drop the key, including the server's own agent
     502 and 500 (they carry a run_id), its 503, 429, 422 and 400. */
  for (const [name, first] of [
    ["final_200", finished()],
    ["server_502_with_run_id", json(502, { code: "model_call_failed",
                                           run_id: "0123456789abcdef", error: "x" })],
    ["server_500_with_run_id", json(500, { code: "unexpected_error",
                                           run_id: "0123456789abcdef", error: "x" })],
    ["server_503_not_configured", json(503, { code: "not_configured", error: "x" })],
    ["final_429", json(429, { code: "rate_limited", error: "x" })],
    ["final_422", json(422, { code: "idempotency_key_reused", run_id: "0123456789abcdef", error: "x" })],
    ["final_400", json(400, { error: "x" })],
  ]) {
    const { client, sent } = scenario([first, finished()]);
    await client.submit(FIELDS); await client.submit(FIELDS);
    assert.notEqual(sent[1].key, sent[0].key, name);
    console.log(name + " keys_same=false");
  }

  /* A replayed success is named as a replay, not a new run. */
  {
    const { client } = scenario([json(200, RUN,
                                       { "X-Idempotent-Replay": "true" })]);
    assert.equal((await client.submit(FIELDS)).replayed, true);
    console.log("replay_header replayed=true");
  }

  /* Client timeout and cancel: outcome unknown, key kept. The server may
     still be running; only this page stopped waiting. */
  {
    const { client, sent } = scenario([hang, finished()], 30);
    const out = await client.submit(FIELDS);
    assert.deepEqual([out.kind, out.reason], ["unknown", "timeout"]);
    await client.submit(FIELDS);
    assert.equal(sent[1].key, sent[0].key);
    console.log("client_timeout outcome_unknown=true keys_same=true");
  }
  {
    const { client, sent } = scenario([hang, finished()]);
    const pending = client.submit(FIELDS);
    setTimeout(() => client.cancel(), 10);
    const out = await pending;
    assert.deepEqual([out.kind, out.reason], ["unknown", "cancelled"]);
    await client.submit(FIELDS);
    assert.equal(sent[1].key, sent[0].key);
    console.log("cancel outcome_unknown=true keys_same=true");
  }

  /* Changed fields are a different intended run: a new key, never the
     kept one (the server would answer 422 for the mismatch). */
  {
    const { client, sent } = scenario([html(504), finished()]);
    await client.submit(FIELDS);
    await client.submit({ ...FIELDS, repo: "other/repo" });
    assert.notEqual(sent[1].key, sent[0].key);
    console.log("changed_fields keys_same=false");
  }

  /* Refresh in the same tab: sessionStorage survives, memory does not.
     The kept fields come back exact, and resending them sends the same
     key and body, session id included, so the fingerprint still matches. */
  {
    const { state, client, sent } = scenario([html(504), finished()]);
    await client.submit(FIELDS);
    assert.ok(state.storage.getItem("patchtrace-pending-run"));
    const reloaded = page(state);
    assert.equal(JSON.stringify(reloaded.client.pendingFields()), JSON.stringify(FIELDS));
    await reloaded.client.submit(reloaded.client.pendingFields());
    assert.equal(reloaded.sent[0].key, sent[0].key);
    assert.equal(reloaded.sent[0].body, sent[0].body);
    assert.equal(state.storage.getItem("patchtrace-pending-run"), null);
    console.log("refresh_sessionstorage fields_restored=true keys_same=true cleared_after_final=true");
  }

  /* Garbage in storage is ignored, not trusted. */
  {
    const storage = makeStorage();
    storage.setItem("patchtrace-pending-run", '{"key":"x","fields":"<script>"}');
    const { client } = page({ storage, keys: { n: 0 }, answers: [finished()] });
    assert.equal(client.pendingFields(), null);
    assert.equal((await client.submit(FIELDS)).kind, "success");
    console.log("garbage_storage ignored=true");
  }

  /* A wrong-shaped 200 is not a finished run: the key is kept, so the
     retry can still ask the server for the real outcome. */
  for (const [name, bad] of [
    ["ok_steps_not_array", { ...RUN, steps: "nope" }],
    ["ok_step_not_object", { ...RUN, steps: [null] }],
    ["ok_execution_broken", { ...RUN, execution: { dependencies: {}, tool_calls: [] } }],
    ["ok_no_plan", { ...RUN, plan_markdown: undefined }],
  ]) {
    const { client, sent } = scenario([json(200, bad), finished()]);
    assert.equal((await client.submit(FIELDS)).kind, "unknown", name);
    assert.equal((await client.submit(FIELDS)).kind, "success", name);
    assert.equal(sent[1].key, sent[0].key, name);
    console.log(name + " keys_same=true");
  }

  console.log("run-client idempotency scenarios: all passed");
})().catch((error) => { console.error(error); process.exit(1); });
