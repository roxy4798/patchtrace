"use strict";

/* The real patchtrace/static/app.js, run in Node against a small fake DOM,
   sessionStorage and fetch. No network, no server, no keys: this proves
   which Idempotency-Key the page sends next, and nothing about what a real
   proxy or a real run does.

     node tests/test_app_js.js
*/

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const APP_JS = fs.readFileSync(
  path.join(__dirname, "..", "patchtrace", "static", "app.js"), "utf8");
const REPO = "example/project";
const MANIFEST = "app/requirements.txt";

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

/* One page load. `storage` and `keys` are shared across loads in the refresh
   scenario, the DOM and the script's memory are not. `answers` is the queue
   of /api/run outcomes: a response, or an Error for a lost connection. */
function loadPage({ storage, keys, answers, defaults }) {
  const elements = {};
  const element = (id) => (elements[id] ||= {
    id, value: "", textContent: "", innerHTML: "", className: "",
    disabled: false, focus() {}, addEventListener(type, fn) { this.on = fn; },
  });
  const radios = ["v1", "v2"].map((value) => ({ value, checked: value === defaults.harness }));
  element("repo").value = defaults.repo;
  element("manifest").value = defaults.manifest;
  const sent = [];
  const sandbox = {
    console,
    sessionStorage: storage,
    crypto: { randomUUID: () => "test-uuid-" + String(++keys.n).padStart(6, "0") },
    document: {
      getElementById: element,
      querySelector(selector) {
        if (selector.endsWith(":checked")) return radios.find((r) => r.checked);
        const value = selector.match(/\[value="(v[12])"\]/)[1];
        return radios.find((r) => r.value === value);
      },
    },
    async fetch(url, options) {
      if (url === "/api/status") {
        return { ok: true, status: 200, json: async () => ({
          model: "test-model",
          gemini: { configured: true, label: "configured" },
          sentry: { configured: true, label: "configured" },
        }) };
      }
      assert.equal(url, "/api/run");
      sent.push({ key: options.headers["Idempotency-Key"], body: options.body });
      const answer = answers.shift();
      assert.ok(answer, "the page sent more runs than the scenario scripted");
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  /* Checking one radio unchecks the other, as in a browser. */
  for (const radio of radios) {
    let checked = radio.checked;
    Object.defineProperty(radio, "checked", {
      get: () => checked,
      set(value) {
        checked = Boolean(value);
        if (checked) for (const other of radios) if (other !== radio) other.checked = false;
      },
    });
  }
  vm.runInNewContext(APP_JS, sandbox, { filename: "app.js" });
  return {
    sent, elements, radios,
    async submit() {
      await element("run-form").on({ preventDefault() {} });
      await new Promise((resolve) => setImmediate(resolve));  // loadStatus()
    },
  };
}

const json = (status, data) => ({
  ok: status >= 200 && status < 300, status, json: async () => data,
});
/* A proxy error page: HTML, so response.json() rejects. */
const html = (status) => ({
  ok: false, status, json: async () => { throw new SyntaxError("not JSON"); },
});
const finished = () => json(200, {
  run_id: "0123456789abcdef", started_at: "2026-12-13T00:00:00Z",
  repo: REPO, manifest_path: MANIFEST, harness: "v1", dependency_count: 8,
  model_steps: 4, tool_calls: 9, tool_failures: 0, tool_cache_hits: 0,
  wall_seconds: 1.5, plan_markdown: "stand-in plan",
});

function scenario(answers, defaults = { repo: REPO, manifest: MANIFEST, harness: "v1" }) {
  const state = { storage: makeStorage(), keys: { n: 0 }, answers };
  return { state, page: loadPage({ ...state, defaults }) };
}

async function keysFor(answers, submits = answers.length) {
  const { page } = scenario(answers);
  for (let i = 0; i < submits; i += 1) await page.submit();
  return page;
}

(async () => {
  /* Unknown outcomes keep the key: the retry asks for that same run. */
  for (const [name, first] of [
    ["network_reject", new TypeError("fetch failed")],
    ["409_in_progress", json(409, { code: "run_in_progress", run_id: "0123456789abcdef",
                                    error: "A run is already in progress." })],
    ["edge_502_html", html(502)],
    ["edge_504_html", html(504)],
    ["edge_502_json_no_run_id", json(502, { error: "Bad Gateway" })],
    ["edge_503_html", html(503)],
  ]) {
    const page = await keysFor([first, finished()]);
    assert.equal(page.sent[1].key, page.sent[0].key, name);
    assert.equal(page.sent[1].body, page.sent[0].body, name);
    console.log(name + " keys_same=true");
  }

  /* The page says the outcome is unknown and that the key was kept. */
  {
    const { page } = scenario([html(502)]);
    await page.submit();
    assert.equal(page.elements["result-note"].textContent, "outcome unknown");
    assert.match(page.elements.result.innerHTML, /Outcome unknown/);
    assert.match(page.elements.result.innerHTML, /HTTP 502 with no run id/);
    assert.match(page.elements.result.innerHTML, /same idempotency key/);
    assert.match(page.elements.result.innerHTML, /instead of starting a new one/);
    console.log("edge_502_wording outcome_unknown=true same_key_advice=true");
  }

  /* Clear final answers from the server drop the key, including its own
     agent 502 and 500, which carry a run_id and are replayed by the
     backend, and its not-connected 503. */
  for (const [name, first] of [
    ["final_200", finished()],
    ["server_502_with_run_id", json(502, { code: "model_call_failed",
                                           run_id: "0123456789abcdef", error: "stand-in" })],
    ["server_500_with_run_id", json(500, { code: "unexpected_error",
                                           run_id: "0123456789abcdef", error: "stand-in" })],
    ["server_503_not_configured", json(503, { code: "not_configured", error: "stand-in" })],
    ["final_429", json(429, { code: "rate_limited", error: "stand-in" })],
  ]) {
    const page = await keysFor([first, finished()]);
    assert.notEqual(page.sent[1].key, page.sent[0].key, name);
    console.log(name + " keys_same=false");
  }

  /* Refresh in the same tab: sessionStorage survives, memory and the form
     do not. The kept fields and harness come back over the page defaults,
     and the next submit sends the same key and the same body, session id
     included, so the server fingerprint still matches. */
  {
    const { state, page } = scenario([html(504), finished()]);
    await page.submit();
    assert.ok(state.storage.getItem("patchtrace-pending-run"));
    const reloaded = loadPage({
      ...state,
      defaults: { repo: "heroku/python-getting-started",
                  manifest: "requirements.txt", harness: "v2" },
    });
    assert.equal(reloaded.elements.repo.value, REPO);
    assert.equal(reloaded.elements.manifest.value, MANIFEST);
    assert.equal(reloaded.radios.find((r) => r.checked).value, "v1");
    assert.equal(reloaded.elements["result-note"].textContent, "outcome unknown");
    await reloaded.submit();
    assert.equal(reloaded.sent[0].key, page.sent[0].key);
    assert.equal(reloaded.sent[0].body, page.sent[0].body);
    assert.equal(state.storage.getItem("patchtrace-pending-run"), null);
    console.log("refresh_sessionstorage fields_restored=true keys_same=true cleared_after_final=true");
  }

  console.log("app.js idempotency scenarios: all passed");
})().catch((error) => { console.error(error); process.exit(1); });
