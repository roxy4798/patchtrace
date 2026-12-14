"use strict";
/* The live run client: one POST /api/run, with the idempotency behaviour
   the original page had, kept exactly. It is a small factory with its
   fetch, storage and clock handed in, so the same code the browser runs
   is the code tests/test_app_js.js drives under Node. No DOM in here.

   One idempotency key per run the person meant to start. The key is only
   dropped when the outcome is known. This server's own final answers say
   so: a finished run, an agent error (502) and an unexpected error (500)
   all carry its run_id, and a not-connected 503 carries code
   "not_configured". A lost connection, a 409, a client timeout, a cancel
   pressed here, and any 5xx without that run_id are not an outcome: a
   proxy in front of the server can answer 502 or 504, often as HTML, when
   it closes a request that sent no data for minutes or when it wakes a
   sleeping service, and the server may still finish the run and remember
   it under this key. So the key and the exact fields are kept, in
   sessionStorage as well as memory, before the request is even sent. A
   refresh in this tab then restores the same fields, and pressing run
   again with them sends the same key, so a server that has that run
   returns it instead of starting another one. A new tab is a new session
   and has neither the key nor the session id the server fingerprinted,
   which is a stated limit, not a recovery path.

   Timeout: the server stops a run at its own 240 second deadline and
   answers with a named error, so the client waits 270 seconds — the
   deadline plus 30 seconds for that answer to arrive. Giving up sooner
   would call a run the server is still finishing unknown; waiting much
   longer only holds a dead request. A client timeout or a cancel stops
   this page waiting and nothing else: the server may keep running, which
   is why both keep the key. */
(function (root) {
  const PENDING_STORAGE_KEY = "patchtrace-pending-run";
  const CLIENT_TIMEOUT_MS = 270000; /* 240s server deadline + 30s margin */

  function create(deps) {
    const doFetch = deps.fetch, storage = deps.storage;
    const timeoutMs = deps.timeoutMs ?? CLIENT_TIMEOUT_MS;
    const newKey = deps.newKey || (() =>
      (root.crypto?.randomUUID && root.crypto.randomUUID()) ||
      "run-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 14));
    let controller = null, cancelled = false;

    function loadPending() {
      try {
        const stored = JSON.parse(storage.getItem(PENDING_STORAGE_KEY) || "null");
        if (!stored || !/^[A-Za-z0-9._-]{16,128}$/.test(stored.key || "") ||
            typeof stored.fields !== "string") return null;
        const fields = JSON.parse(stored.fields);
        if (!fields || typeof fields.repo !== "string" ||
            typeof fields.manifest_path !== "string" ||
            !["v1", "v2"].includes(fields.harness) ||
            typeof fields.session_id !== "string") return null;
        return { key: stored.key, fields: stored.fields };
      } catch (_) { return null; }
    }
    let pending = loadPending(); /* {key, fields} or null */
    function savePending() {
      try {
        if (pending) storage.setItem(PENDING_STORAGE_KEY, JSON.stringify(pending));
        else storage.removeItem(PENDING_STORAGE_KEY);
      } catch (_) { /* storage refused: the in-memory key still works this page */ }
    }

    /* A 200 is only this server's finished run when it has the run's
       shape. A partial or wrong-shaped 200 (a proxy or a skewed deploy)
       used to drop the key and then crash the page rendering it; it is
       an unknown outcome, so the kept key can ask for the real run. */
    function isRunResponse(d) {
      const obj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
      if (!obj(d) || typeof d.run_id !== "string" || !d.run_id ||
          typeof d.plan_markdown !== "string" || typeof d.repo !== "string" ||
          typeof d.manifest_path !== "string" || typeof d.model !== "string" ||
          !Array.isArray(d.steps) ||
          !d.steps.every((x) => obj(x) && Number.isFinite(x.step))) return false;
      if (d.execution === undefined || d.execution === null) return true;
      return obj(d.execution) && Array.isArray(d.execution.dependencies) &&
        Array.isArray(d.execution.tool_calls) &&
        d.execution.dependencies.every((x) => obj(x) && typeof x.name === "string") &&
        d.execution.tool_calls.every((x) => obj(x) && typeof x.tool === "string");
    }

    /* True when a response cannot be this server's final word on the run. */
    function outcomeIsUnknown(response, data) {
      const hasRunId = Boolean(data && typeof data.run_id === "string" && data.run_id);
      if (response.ok) return !isRunResponse(data);
      if (response.status < 500) return false; /* 409 is handled by the caller */
      if (hasRunId) return false; /* the server's own 500 or agent 502, replayed by key */
      return !(response.status === 503 && data && data.code === "not_configured");
    }

    return {
      pendingFields: () => (pending ? JSON.parse(pending.fields) : null),
      hasPending: () => !!pending,
      /* Stops this page waiting. The server is not told and may finish
         the run; the kept key is how the outcome is asked for again. */
      cancel() { cancelled = true; controller?.abort(); },

      /* fields: {repo, manifest_path, harness, session_id}.
         Answers one of:
           {kind:"success", status, data}
           {kind:"in_progress", status:409, data}        key kept
           {kind:"unknown", reason, status?, data?}      key kept
           {kind:"final_error", status, data}            key dropped */
      async submit(fields) {
        const body = JSON.stringify(fields);
        if (!pending || pending.fields !== body) pending = { key: newKey(), fields: body };
        savePending(); /* before sending, so a refresh mid-run keeps the key */
        cancelled = false;
        controller = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
        try {
          const response = await doFetch("/api/run", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Idempotency-Key": pending.key },
            body,
            signal: controller.signal,
          });
          const data = await response.json().catch(() => ({}));
          if (response.status === 409) return { kind: "in_progress", status: 409, data };
          if (outcomeIsUnknown(response, data))
            return { kind: "unknown", reason: "http", status: response.status, data };
          /* A clear final answer, so the next deliberate run is a new run.
             A finished outcome is still replayed by the backend for anyone
             who sends this key again; this page no longer needs it. */
          pending = null; savePending();
          return response.ok
            ? { kind: "success", status: response.status, data,
                replayed: response.headers?.get?.("X-Idempotent-Replay") === "true" }
            : { kind: "final_error", status: response.status, data };
        } catch (_) {
          /* pending stays, so a retry with the same fields reuses its key. */
          return { kind: "unknown",
                   reason: cancelled ? "cancelled" : timedOut ? "timeout" : "network" };
        } finally { clearTimeout(timer); controller = null; }
      },
    };
  }
  root.PatchTraceRunClient = { create, CLIENT_TIMEOUT_MS, PENDING_STORAGE_KEY };
})(typeof window !== "undefined" ? window : globalThis);
