"use strict";

/* PatchTrace front end. No framework, no sample data: if the server says
   it is not connected, the page says so too. */

const $ = (id) => document.getElementById(id);

/* The browser's own session id. Sentry groups runs from this tab into one
   conversation; the server never invents an id when there is none. */
function sessionId() {
  let id = sessionStorage.getItem("patchtrace-session");
  if (!id) {
    id = (crypto.randomUUID && crypto.randomUUID()) ||
      "s-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
    sessionStorage.setItem("patchtrace-session", id);
  }
  return id;
}

function paintStatus(status) {
  const gemini = status.gemini || {};
  const sentry = status.sentry || {};
  $("status-gemini").textContent = gemini.label || "unknown";
  $("status-sentry").textContent = sentry.label || "unknown";
  $("dot-gemini").className = "dot " + (gemini.configured ? "on" : "off");
  $("dot-sentry").className = "dot " + (sentry.configured ? "on" : "off");
  $("status-model").textContent = status.model ? "model " + status.model : "";
  if (!gemini.configured) {
    $("run-hint").textContent =
      "Gemini is not connected on this server, so a run will be refused rather than simulated. " +
      "Set GEMINI_API_KEY (and SENTRY_DSN for traces) and restart.";
  }
}

async function loadStatus() {
  try {
    const response = await fetch("/api/status");
    paintStatus(await response.json());
  } catch (_) {
    $("status-gemini").textContent = "server unreachable";
    $("status-sentry").textContent = "server unreachable";
  }
}

/* A small, safe Markdown reader for the plan: escape everything first,
   then headings, tables, lists, bold and code. Model output is never
   trusted as HTML. */
function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function inline(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
}

function renderMarkdown(markdown) {
  const lines = String(markdown || "").split("\n");
  const out = [];
  let i = 0;
  const isTableRow = (line) => /^\s*\|.*\|\s*$/.test(line);
  const cells = (line) =>
    line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }

    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) { out.push("<h3>" + inline(heading[1]) + "</h3>"); i += 1; continue; }

    if (isTableRow(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && isTableRow(lines[i])) { rows.push(cells(lines[i])); i += 1; }
      out.push(
        '<div class="table-wrap"><table><thead><tr>' +
        head.map((c) => '<th scope="col">' + inline(c) + "</th>").join("") +
        "</tr></thead><tbody>" +
        rows.map((r) => "<tr>" + r.map((c) => "<td>" + inline(c) + "</td>").join("") + "</tr>").join("") +
        "</tbody></table></div>"
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i += 1;
      }
      out.push("<ul>" + items.map((t) => "<li>" + inline(t) + "</li>").join("") + "</ul>");
      continue;
    }

    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !/^#{1,4}\s/.test(lines[i]) &&
           !isTableRow(lines[i]) && !/^\s*[-*]\s+/.test(lines[i])) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    out.push("<p>" + inline(paragraph.join(" ")) + "</p>");
  }
  return out.join("\n");
}

function showNotice(title, message) {
  $("result").innerHTML =
    '<div class="notice"><b>' + escapeHtml(title) + "</b>" + escapeHtml(message) + "</div>";
}

function showPlan(data) {
  /* tool_calls is calls that reached execution, cache hits included. It is
     not what the model asked for: v2 drops identical calls in one batch
     before execution, so requested, executed and dropped are shown apart,
     each only when the response actually carries it. */
  const stats = [
    ["harness", data.harness],
    ["dependencies", data.dependency_count],
    ["model steps", data.model_steps],
  ];
  if (Number.isFinite(data.tool_calls_requested)) {
    stats.push(["tool calls requested", data.tool_calls_requested]);
  }
  stats.push(["tool calls executed", data.tool_calls]);
  if (Number.isFinite(data.tool_calls_deduped)) {
    stats.push(["duplicates dropped", data.tool_calls_deduped]);
  }
  stats.push(["tool failures", data.tool_failures], ["cache hits", data.tool_cache_hits]);
  if (Number.isFinite(data.tool_retries)) {
    stats.push(["tool retries", data.tool_retries]);
  }
  stats.push(["wall time", data.wall_seconds + "s"]);
  $("result-note").textContent = data.repo + " · " + data.manifest_path +
    (data.started_at ? " · started " + data.started_at : "") +
    (data.run_id ? " · run " + data.run_id.slice(0, 8) : "");
  $("result").innerHTML =
    '<ul class="stats">' +
    stats.map(([k, v]) => "<li>" + escapeHtml(k) + " <b>" + escapeHtml(String(v)) + "</b></li>").join("") +
    "</ul>" +
    '<p class="hint">Counted in this run. Executed includes cache hits; duplicates dropped ' +
    "never reached execution, and tool retries is a total for the whole run, not per span. " +
    "Token usage and span timing are in Sentry, under " +
    "<code>invoke_agent PatchTrace</code> with <code>app.harness=" + escapeHtml(data.harness) + "</code>.</p>" +
    '<div class="plan">' + renderMarkdown(data.plan_markdown) + "</div>";
}

/* One idempotency key per run the person meant to start. A double submit
   is ignored here and refused by the server anyway.

   The key is only dropped when the outcome is known. This server's own
   final answers say so: a finished run, an agent error (502) and an
   unexpected error (500) all carry its run_id, and a not-connected 503
   carries code "not_configured". A lost connection, a 409, and any 5xx
   without that run_id are not an outcome: a proxy in front of the server
   can answer 502 or 504, often as HTML, when it closes a request that
   sent no data for minutes or when it wakes a sleeping service, and the
   server may still finish the run and remember it under this key. So the
   key and the exact fields are kept, in sessionStorage as well as memory,
   before the request is even sent. A refresh in this tab then restores the
   same fields, and pressing run again with them sends the same key, so a
   server that has that run returns it instead of starting another one. A
   new tab is a new session and has neither the key nor the session id the
   server fingerprinted, which is a stated limit, not a recovery path. */
const PENDING_STORAGE_KEY = "patchtrace-pending-run";
let runActive = false;

function loadPendingRun() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(PENDING_STORAGE_KEY) || "null");
    if (!stored || !/^[A-Za-z0-9._-]{16,128}$/.test(stored.key || "") ||
        typeof stored.fields !== "string") return null;
    const fields = JSON.parse(stored.fields);
    if (!fields || typeof fields.repo !== "string" ||
        typeof fields.manifest_path !== "string" ||
        !["v1", "v2"].includes(fields.harness) ||
        typeof fields.session_id !== "string") return null;
    return { key: stored.key, fields: stored.fields };
  } catch (_) {
    return null;
  }
}

let pendingRun = loadPendingRun();  // {key, fields} or null

function savePendingRun() {
  try {
    if (pendingRun) {
      sessionStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(pendingRun));
    } else {
      sessionStorage.removeItem(PENDING_STORAGE_KEY);
    }
  } catch (_) { /* storage refused: the in-memory key still works this page */ }
}

function clearPendingRun() {
  pendingRun = null;
  savePendingRun();
}

const SAME_KEY_ADVICE =
  "Wait, then press Run the review again with these same fields. This page " +
  "kept the same idempotency key, so if the server has that run it returns " +
  "that run instead of starting a new one. Do not change the fields or " +
  "open a new tab to try again, and check Sentry too, if it is configured.";

function showUnknownOutcome(detail) {
  $("result-note").textContent = "outcome unknown";
  showNotice("Outcome unknown",
    "PatchTrace cannot tell whether the server received or finished this " +
    "run" + detail + ". The server may still be finishing it. " + SAME_KEY_ADVICE);
}

/* After a refresh the form would otherwise show its defaults, and a submit
   with those different fields would throw the kept key away. Put the kept
   run's fields, harness and session id back, and say why they are there. */
function restorePendingRun() {
  if (!pendingRun) return;
  const fields = JSON.parse(pendingRun.fields);
  try { sessionStorage.setItem("patchtrace-session", fields.session_id); } catch (_) {}
  $("repo").value = fields.repo;
  $("manifest").value = fields.manifest_path;
  const radio = document.querySelector(
    'input[name="harness"][value="' + fields.harness + '"]');
  if (radio) radio.checked = true;
  showUnknownOutcome(" before this page was reloaded");
}

/* True when a response cannot be this server's final word on the run. */
function outcomeIsUnknown(response, data) {
  const hasRunId = Boolean(data && typeof data.run_id === "string" && data.run_id);
  if (response.ok) return !hasRunId;
  if (response.status < 500) return false;  // 409 is handled by the caller
  if (hasRunId) return false;  // the server's own 500 or agent 502, replayed by key
  return !(response.status === 503 && data && data.code === "not_configured");
}

$("run-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (runActive) return;
  const button = $("run-button");
  const harness = document.querySelector('input[name="harness"]:checked').value;
  const fields = JSON.stringify({
    repo: $("repo").value.trim(),
    manifest_path: $("manifest").value.trim(),
    harness,
    session_id: sessionId(),
  });
  if (!pendingRun || pendingRun.fields !== fields) {
    pendingRun = {
      key: (crypto.randomUUID && crypto.randomUUID()) ||
        "run-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 14),
      fields,
    };
  }
  savePendingRun();  // before sending, so a refresh mid-run keeps the key
  runActive = true;
  button.disabled = true;
  button.textContent = "Running the " + harness + " review…";
  $("result-note").textContent = "running";
  $("result").innerHTML =
    '<p class="empty">The agent is reading the manifest and asking the registries. ' +
    "This is a real run, so it takes as long as the model and the registries take.</p>";
  try {
    const response = await fetch("/api/run", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": pendingRun.key,
      },
      body: fields,
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 409) {
      /* The key stays: the same key later returns that run's outcome. */
      $("result-note").textContent = "run in progress";
      showNotice("The run did not finish",
        (data.error || "A run is already in progress on this server.") +
        " " + SAME_KEY_ADVICE);
      return;
    }
    if (outcomeIsUnknown(response, data)) {
      /* A proxy 502/504 or any other 5xx with no run id from this server.
         The key stays, exactly as for a lost connection. */
      showUnknownOutcome(
        " (HTTP " + response.status + " with no run id from the server)");
      return;
    }
    /* A clear final answer from the server, so the next deliberate run is
       a new run. A finished outcome is still replayed by the backend for
       anyone who sends this key again; this page no longer needs it. */
    clearPendingRun();
    if (!response.ok) {
      /* Refusals before the agent starts made no run. A 500 or 502 that
         carries a run id can arrive after model quota was spent, so it
         must not say that, unless the server says no run was started. */
      $("result-note").textContent =
        [400, 413, 415, 422, 429, 503].includes(response.status) ||
        data.code === "run_not_started" ? "no run made"
        : "run did not finish";
      showNotice(
        response.status === 503 ? "Not connected" : "The run did not finish",
        data.error || ("Server answered HTTP " + response.status + ".")
      );
      return;
    }
    showPlan(data);
  } catch (_) {
    /* pendingRun stays, so a retry with the same fields reuses its key. */
    showUnknownOutcome("");
  } finally {
    runActive = false;
    button.disabled = false;
    button.textContent = "Run the review";
    loadStatus();
    /* The result panel sits below the trace schematic, well off screen on
       a phone, and disabling the button dropped keyboard focus. Move to
       the result so the answer (or the refusal) is actually seen. */
    $("result-heading").focus();
  }
});

restorePendingRun();
loadStatus();
