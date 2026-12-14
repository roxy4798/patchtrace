"use strict";
/* PatchTrace Agent Forensics Studio.
   The unit of investigation is one dependency, not one node. Each case is
   a single strand through four logical stations (manifest, registry,
   advisories, the model's plan); a call that never happened is a visible
   gap in the wire, never a box pretending to be a result. Selecting a
   case re-lays-out the canvas around it: the strand rises, its evidence
   opens as cards, the other cases compress into a context band, and a
   dossier carries the lens (verified / model claim / unsupported /
   unchecked). Zero runtime libraries: the graph shape is known, the
   static allowlist is fixed, and every position here is layout.

   Honesty rules, unchanged from the foundation: stations are logical
   order, not time (span positions were not saved); recorded dependency
   facts are the 13 Dec manual check, not tool payloads; latest is not
   safe; one v1/v2 pair is not a benchmark; live shows only a real
   /api/run response and never borrows recorded data. Every API or
   recorded value goes through esc(). */
const D = window.STUDIO_DATA;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (n) => Number(n).toLocaleString("en-US");
const ms = (n) => n == null ? "not recorded"
  : n >= 1000 ? (n / 1000).toFixed(2) + "s"
  : Number(n).toFixed(2).replace(/\.?0+$/, "") + "ms";
const secs = (v) => v == null ? "not recorded" : ms(v * 1000);
const norm = (x, eco) => { const s = String(x ?? "").toLowerCase();
  return eco === "npm" ? s : s.replace(/[-_.]+/g, "-"); };

/* Plan-check warnings, copied from remediation-2026-12-14/
   VERIFIKASI-PLAN-CHECK.md via the foundation (checked 14 Dec 2026
   against the three saved plans; tool facts there came from the manual
   accuracy check, because the old responses did not save tool results). */
const PLAN_CHECK = {
  v1: [
    ["advisory_id_missing", "Werkzeug", "OSV showed PYSEC-2026-2043 for Werkzeug, but the plan does not name it."],
    ["advisory_id_missing", "Werkzeug", "OSV showed PYSEC-2026-2044 for Werkzeug, but the plan does not name it."],
    ["advisory_id_missing", "Werkzeug", "OSV showed PYSEC-2026-2045 for Werkzeug, but the plan does not name it."],
    ["unsupported_claim", null, "The plan says \u201cNo lockfile was present in the repository\u201d, which states a lockfile verdict about the whole repository, but only one manifest was read."]],
  v2: [
    ["source_missing", null, "The tools used raw.githubusercontent.com, but the plan does not name it as a source."],
    ["unsupported_claim", null, "The plan says \u201clatest features\u201d, which claims what a release contains, but no tool read a changelog."],
    ["unsupported_claim", null, "The plan says \u201cNo lockfile was present in the repository\u201d, which states a lockfile verdict about the whole repository, but only one manifest was read."]],
  demo: [
    ["source_missing", null, "The tools used raw.githubusercontent.com, but the plan does not name it as a source."],
    ["unsupported_claim", null, "The plan says \u201cNo lockfile was present in the repository\u201d, which states a lockfile verdict about the whole repository, but only one manifest was read."]],
};
const STEP_NAME = { 1: "Fetch the manifest", 2: "Look up the packages",
  3: "Check advisories", 4: "Write the upgrade plan" };

/* The model's own row for one package, read out of the saved plan table.
   This is a claim to audit, never a fact source. */
function planRow(plan, name) {
  for (const line of String(plan || "").split("\n")) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line.split("|").map((c) => c.trim()).filter((c, i, a) => i > 0 && i < a.length - 1);
    if (cells.length >= 2 && norm(cells[0].replace(/`/g, "")) === norm(name))
      return cells.map((c) => c.replace(/`/g, ""));
  }
  return null;
}
const pickCall = (list) => [...list].reverse().find((c) => c.status !== "error")
  || list[list.length - 1] || null;

function recordedRun(id) {
  const src = {
    demo: { name: "Demo run", when: "14 Dec 2026 WIB", harness: "v2",
      graph: D.logical_graphs.demo_2026_12_14, res: D.demo_run.response,
      sentry: D.demo_run.sentry, plan: D.demo_run.response.plan_markdown,
      traceId: D.demo_run.sentry.trace_id, rootLabel: "4801.285982ms",
      note: "After the trace-boundary fix. Not a third comparison run; its plan was not re-scored." },
    v1: { name: "Original pair · v1", when: "13 Dec 2026", harness: "v1",
      graph: D.logical_graphs.v1, res: D.original_pair.v1.response_summary,
      sentry: D.original_pair.v1.sentry, plan: D.original_pair.v1.plan_markdown,
      traceId: D.original_pair.shared_trace_id, rootLabel: "7.641021013s",
      note: "Shared one trace with v2. The dashboard 5.15min includes idle time and is not latency." },
    v2: { name: "Original pair · v2", when: "13 Dec 2026", harness: "v2",
      graph: D.logical_graphs.v2, res: D.original_pair.v2.response_summary,
      sentry: D.original_pair.v2.sentry, plan: D.original_pair.v2.plan_markdown,
      traceId: D.original_pair.shared_trace_id, rootLabel: "4700.310946ms",
      note: "Shared one trace with v1. The dashboard 5.15min includes idle time and is not latency." },
  }[id];
  const nodes = src.graph.nodes, tools = nodes.filter((n) => n.kind === "tool");
  const call = (n) => n && ({ tool: n.tool, step: n.requested_at_step,
    duration: ms(n.duration_ms_displayed), durationMs: n.duration_ms_displayed, status: "recorded", cache: false });
  const warnings = PLAN_CHECK[id].map(([code, pkg, detail]) => ({ code, package: pkg, detail }));
  return { id, recorded: true, ...src, warnings,
    repo: D.task.repo, manifestPath: D.task.manifest_path, model: D.task.model,
    runId: src.res.run_id,
    steps: nodes.filter((n) => n.kind === "model").map((n) => ({ step: n.step,
      name: STEP_NAME[n.step], usage: n.usage, duration: n.span.duration_displayed +
        (n.span.duration_is_rounded_display ? " (rounded)" : ""),
      durationMs: n.span.duration_ms_displayed, finish: n.finish_reason })),
    fetchCall: call(tools.find((n) => n.tool === "fetch_manifest")),
    deps: D.accuracy.dependencies.map((d, i) => ({
      name: d.package, line: i + 1, declared: "==" + d.declared,
      declaredBare: d.declared, latest: d.pypi_latest_at_check,
      osv: d.osv === "found" ? "found" : d.osv === "not checked" ? "not_checked" : "none",
      count: d.advisory_count ?? null, ids: d.advisory_ids_manual || [],
      idSource: "manual OSV check, 13 Dec 2026",
      lookup: tools.filter((n) => n.tool === "lookup_package" && n.subject === d.package).map(call),
      advisory: tools.filter((n) => n.tool === "check_advisories" && n.subject === d.package).map(call),
      warnings: warnings.filter((w) => w.package === d.package),
      row: planRow(src.plan, d.package) })) };
}

function liveRun(res) {
  const ex = res.execution || {}, calls = ex.tool_calls || [], eco = ex.ecosystem;
  const call = (c) => ({ tool: c.tool, step: c.requested_at_step,
    duration: secs(c.duration_seconds), durationMs: c.duration_seconds == null ? null : c.duration_seconds * 1000, status: c.status, error: c.error_code,
    cache: !!c.cache_hit });
  const mine = (tool, name) => calls.filter((c) => c.tool === tool &&
    norm(c.subject, eco) === norm(name, eco)).map(call);
  const warnings = res.plan_check?.warnings || [];
  return { id: "live", recorded: false, name: "Live run", harness: res.harness,
    when: "this server", res, plan: res.plan_markdown, warnings,
    repo: res.repo, manifestPath: res.manifest_path, model: res.model,
    runId: res.run_id, traceId: res.sentry_trace_id || null,
    rootLabel: res.wall_seconds != null ? res.wall_seconds + "s wall" : "wall not reported",
    note: ex.note || "",
    steps: (res.steps || []).map((s) => ({ step: s.step,
      name: STEP_NAME[s.step] || `Model step ${s.step}`, usage: s.usage || {},
      duration: secs(s.duration_seconds),
      durationMs: s.duration_seconds == null ? null : s.duration_seconds * 1000,
      finish: s.finish_reason })),
    fetchCall: (() => { const c = pickCall(calls.filter((x) => x.tool === "fetch_manifest"));
      return c ? call(c) : null; })(),
    deps: (ex.dependencies || []).map((d, i) => ({
      name: d.name, line: null, index: i + 1, declared: d.declared,
      declaredBare: d.check_version || d.declared, latest: d.latest_version,
      osv: d.advisory_status === "found" ? "found"
        : d.advisory_status === "none_found" ? "none" : "not_checked",
      count: d.advisory_count ?? null, ids: (d.advisories || []).map((a) => a.id).filter(Boolean),
      idSource: "OSV answer in this run" + (d.advisories_shown != null && d.advisory_count != null
        && d.advisories_shown < d.advisory_count ? `, ${d.advisories_shown} of ${d.advisory_count} shown` : ""),
      versionChecked: d.version_checked,
      lookup: mine("lookup_package", d.name), advisory: mine("check_advisories", d.name),
      warnings: warnings.filter((w) => norm(w.package, eco) === norm(d.name, eco)),
      row: planRow(res.plan_markdown, d.name) })) };
}

const state = {
  mode: "investigate",            /* investigate | trace | diff */
  runId: "demo", focus: null, step: 2, query: "all", search: "",
  zoom: "evidence", lens: true, replay: null, replayTimer: null, gapOpen: false,
  diffStep: 3, traceSel: "shared", toolsOpen: false, inspector: false, motionOff: false,
  live: { status: null, statusError: null, result: null, phase: "idle",
    message: null, startedAt: null,
    form: { repo: "heroku/python-getting-started", manifest_path: "requirements.txt", harness: "v2" } },
};
const run = () => state.runId === "live"
  ? (state.live.result ? liveRun(state.live.result) : null)
  : recordedRun(state.runId);
const STATIONS = [
  { id: "manifest", x: 34, label: "MANIFEST", stepOf: (r) => r.fetchCall?.step ?? 1 },
  { id: "registry", x: 50.5, label: "REGISTRY", stepOf: (r) => r.deps.flatMap((d) => d.lookup)[0]?.step ?? 2 },
  { id: "advisories", x: 67, label: "ADVISORIES", stepOf: (r) => r.deps.flatMap((d) => d.advisory)[0]?.step ?? 3 },
  { id: "plan", x: 83, label: "MODEL PLAN", stepOf: (r) => r.steps[r.steps.length - 1]?.step ?? 4 },
];
const depByName = (r, n) => r?.deps.find((d) => d.name === n) || null;
function queryMatch(r, d) {
  if (state.search && !d.name.toLowerCase().includes(state.search.toLowerCase())) return false;
  return state.query === "all" ? true
    : state.query === "found" ? d.osv === "found"
    : state.query === "unchecked" ? d.osv === "not_checked"
    : state.query === "flagged" ? d.warnings.length > 0
    : true;
}

/* ---------- chrome ---------- */
function renderChrome() {
  const r = run(), live = state.runId === "live";
  $("#topbar").innerHTML = `
    <div class="brand"><svg class="mark" viewBox="0 0 28 28" aria-hidden="true">
      <path d="M3 7h9M3 14h14M3 21h7" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="15" cy="7" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <path d="M20 11l3 3-3 3-3-3z" fill="currentColor"/>
      <circle cx="13" cy="21" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2.5 2"/></svg>
      <div><strong>PatchTrace</strong><span>AGENT FORENSICS STUDIO</span></div></div>
    <nav class="modes" aria-label="Studio mode">
      ${[["investigate", "Overview"], ["trace", "Trace"], ["diff", "Tokens"]]
        .map(([m, t]) => `<button data-mode="${m}" aria-pressed="${state.mode === m}">${t}</button>`).join("")}
    </nav>
    <div class="top-right">
      <span class="pill${live ? " live" : ""}" id="runPill">${live
        ? (r ? "● LIVE · " + esc(r.runId.slice(0, 8)) : "○ LIVE SERVER")
        : "● RECORDED · NOT A NEW RUN"}</span>
      <button class="btn quiet" id="motionBtn" aria-pressed="${state.motionOff}" title="Turn camera and interface motion on or off">${state.motionOff ? "Motion off" : "Motion calm"}</button>
      <button class="btn quiet" id="toolsBtn" aria-expanded="${state.toolsOpen}" title="Runs, filters, search, zoom, lens and replay">Tools ${state.toolsOpen ? "↑" : "↓"}</button>
      <button class="btn" id="presentBtn" title="Presentation mode (P)">Present</button>
      <button class="btn primary" id="liveBtn">New live run…</button>
    </div>`;
  $("#topbar").querySelectorAll("[data-mode]").forEach((b) => b.onclick = () => setMode(b.dataset.mode));
  $("#presentBtn").onclick = togglePresent;
  $("#toolsBtn").onclick = () => { state.toolsOpen = !state.toolsOpen; renderChrome(); layout(true); $("#toolsBtn")?.focus(); };
  $("#motionBtn").onclick = () => { state.motionOff = !state.motionOff;
    document.body.classList.toggle("motion-off", state.motionOff);
    /* transitions snap to their ends, so the travelling ghost must
       not outlive them */
    if (state.motionOff) { travelClock++; relayClock++;
      $("#canvas")?.classList.remove("travelling", "relaying"); }
    renderChrome(); $("#motionBtn")?.focus(); };
  $("#liveBtn").onclick = openLive;

  const queries = r ? [["all", "All cases", r.deps.length],
    ["found", "Advisories", r.deps.filter((d) => d.osv === "found").length],
    ["unchecked", r.recorded ? "Never checked" : "Unchecked", r.deps.filter((d) => d.osv === "not_checked").length],
    ["flagged", "Cases flagged", r.deps.filter((d) => d.warnings.length).length]] : [];
  $("#contextbar").classList.toggle("open", state.toolsOpen);
  $("#contextbar").innerHTML = `
    <div class="runpick" role="group" aria-label="Run">
      ${[["demo", "Demo", "v2"], ["v1", "Pair", "v1"], ["v2", "Pair", "v2"], ["live", "Live", ""]]
        .map(([id, t, v]) => `<button data-run="${id}" aria-pressed="${state.runId === id}">${t}${v ? `<span class="v">${v}</span>` : ""}</button>`).join("")}
    </div>
    ${state.mode === "investigate" && r ? `<div class="ctx-sep"></div>
    <div class="queries" role="group" aria-label="Visual query"><span class="q-label">QUERY</span>
      ${queries.map(([q, t, n]) => `<button class="chip" data-query="${q}" aria-pressed="${state.query === q}">${t}<b>${n}</b></button>`).join("")}
    </div>
    <div class="ctx-right">
      <input class="search" id="search" type="search" placeholder="Find a case  ( / )" value="${esc(state.search)}" aria-label="Find a dependency">
      <div class="seg" role="group" aria-label="Semantic zoom">
        ${[["map", "Map"], ["evidence", "Evidence"], ["detail", "Detail"]].map(([z, t]) =>
          `<button data-zoom="${z}" aria-pressed="${state.zoom === z}">${t}</button>`).join("")}
      </div>
      <button class="btn" id="lensBtn" aria-pressed="${state.lens}" title="Evidence lens: verified, model claim, unsupported, unchecked">Evidence lens</button>
      <button class="btn" id="replayBtn" title="Replay the recorded logical order">▶ Replay</button>
    </div>` : `<span class="note" style="margin-left:4px">${state.mode === "trace"
      ? "Root spans only — the one place real clock positions were saved."
      : state.mode === "diff" ? "One run per harness, same locked task. Not a benchmark."
      : "Nothing is drawn until a real response answers."}</span>`}`;
  $("#contextbar").querySelectorAll("[data-run]").forEach((b) => b.onclick = () => setRun(b.dataset.run));
  $("#contextbar").querySelectorAll("[data-query]").forEach((b) => b.onclick = () => {
    state.query = b.dataset.query; state.focus = null; stopReplay(false);
    if (state.query === "unchecked") state.gapOpen = true; /* asking about gaps opens the sheaf */
    renderChrome(); layout(); renderDossier(); flyTo({ x: 0, y: 0, k: 1 }, 620); });
  $("#contextbar").querySelectorAll("[data-zoom]").forEach((b) => b.onclick = () => {
    state.zoom = b.dataset.zoom; state.focus = null; stopReplay(false);
    if (state.zoom === "detail") state.gapOpen = true;   /* semantic zoom discloses the sheaf */
    if (state.zoom === "map") state.gapOpen = false;
    renderChrome(); layout(); renderDossier();
    flyTo(state.zoom === "detail" ? { x: -25, y: -12, k: 1.03 } : { x: 0, y: 0, k: 1 }, 640); });
  const s = $("#search");
  if (s) s.oninput = () => { state.search = s.value; state.focus = null; stopReplay(false);
    const rr = run();
    if (s.value && rr?.deps.some((d) => weightOf(d) === "gap"
      && d.name.toLowerCase().includes(s.value.toLowerCase()))) state.gapOpen = true;
    layout(); renderDossier(); };
  const lens = $("#lensBtn");
  if (lens) lens.onclick = () => { state.lens = !state.lens; renderChrome(); layout(); renderDossier(); };
  const rep = $("#replayBtn");
  if (rep) rep.onclick = () => startReplay();
  renderStatus();
}
function renderStatus() {
  const r = run();
  $("#statusbar").innerHTML = r ? `
    <span class="rec${r.recorded ? "" : " live"}">${r.recorded ? "RECORDED" : "LIVE"}</span>
    <span>${esc(r.name)} · ${esc(r.when)} · ${esc(r.harness)}</span>
    <span id="statusFocus">${state.focus ? "case: " + esc(state.focus) : r.deps.length + " cases"}</span>
    <span class="sp">logical stations, not time · latest is not safe · Esc back</span>`
    : `<span class="rec live">LIVE</span><span>no run yet — recorded data is never shown here</span>`;
}

/* ---------- the strand canvas ---------- */
let canvasKey = null, worldBottom = 0;
const flagOf = (d) => d.osv === "found" ? `<span class="flag found">${d.count ?? "?"} ADV</span>`
  : d.osv === "none" ? `<span class="flag none">NONE FOUND</span>`
  : `<span class="flag unchecked">UNCHECKED</span>`;
/* Node anatomy: a socketed evidence plate. The plate carries the
   actual recorded value, its evidence state, and the call that
   produced it -- the overview is readable without opening anything.
   A call that never happened is an empty, hatched, dashed socket. */
function pinHtml(r, d, st) {
  const x = STATIONS.find((s) => s.id === st).x;
  let cls = "", ev = "verified", cap = "", val = "";
  if (st === "manifest") { cls = "square"; val = d.declared;
    cap = d.line ? "manifest line " + d.line : "declared pin"; }
  if (st === "registry") {
    const c = pickCall(d.lookup);
    if (!c) { cls = "gap"; ev = "unchecked"; val = "no call"; cap = "registry never asked"; }
    else if (c.status === "error") { cls = "err"; ev = "unchecked"; val = "call failed"; cap = c.error || "lookup failed"; }
    else { val = d.latest || "unknown";
      cap = "latest · " + c.duration + (c.cache ? " · cache" : "") + (d.lookup.length > 1 ? ` · ${d.lookup.length} calls` : ""); }
  }
  if (st === "advisories") {
    const c = pickCall(d.advisory);
    if (!c) { cls = "gap"; ev = "unchecked"; val = "not checked"; cap = "no OSV call"; }
    else if (c.status === "error") { cls = "err"; ev = "unchecked"; val = "call failed"; cap = c.error || "OSV failed"; }
    else { cls = d.osv === "found" ? "found" : "none";
      val = d.osv === "found" ? (d.count ?? "?") + " found" : "none found";
      cap = "OSV · " + c.duration + (d.advisory.length > 1 ? ` · ${d.advisory.length} calls` : ""); }
  }
  if (st === "plan") { cls = "claim"; ev = d.warnings.some((w) => w.code === "unsupported_claim")
    ? "unsupported" : "claim";
    val = d.row?.[2] ? "→ " + d.row[2] : d.row ? "in plan" : "not named";
    cap = d.warnings.length ? `${d.warnings.length} warning${d.warnings.length > 1 ? "s" : ""} · this case`
      : d.row ? "the model's row" : "no row in the plan"; }
  const call = st === "registry" ? pickCall(d.lookup) : st === "advisories" ? pickCall(d.advisory) : null;
  const bar = call?.durationMs && call.status !== "error" ? `<span class="dbar"><i style="width:${Math.max(4, Math.min(100, call.durationMs / Math.max(...r.deps.flatMap((x) => [...x.lookup, ...x.advisory]).map((c) => c.durationMs || 0), 1) * 100)).toFixed(0)}%"></i></span>` : "";
  const EVL = { verified: "VERIFIED", claim: "MODEL CLAIM", unsupported: "UNSUPPORTED", unchecked: "UNCHECKED" };
  const more = st === "manifest" ? (r.fetchCall ? `fetch_manifest · ${r.fetchCall.duration}` : "no fetch call recorded")
    : st === "registry" ? (call ? `${call.tool} · step ${call.step ?? "—"}` : "registry never asked")
    : st === "advisories" ? (d.osv === "found" && d.ids.length ? d.ids[0] + (d.ids.length > 1 ? ` +${d.ids.length - 1} ids` : "")
      : call && call.status !== "error" ? "OSV knew none for this pin" : "unknown, not safe")
    : (d.row ? "a claim, not a tool result" : "absent from the plan");
  return `<div class="pin ${cls}" data-pin="${st}" data-ev="${ev}" style="left:${x}%">
    <div class="plate"><span class="pin-st">${STATIONS.find((s2) => s2.id === st).label}</span><span class="pst"><i></i>${EVL[ev]}</span>
      <span class="val">${esc(val)}</span>
      <span class="cap">${esc(cap)}</span><span class="more">${esc(more)}</span>${bar}</div>
    <div class="dot"></div></div>`;
}
function wireHtml(d) {
  const gap = !pickCall(d.advisory) || pickCall(d.advisory).status === "error";
  const lookGap = !pickCall(d.lookup) || pickCall(d.lookup).status === "error";
  /* Cased connector: a dark sleeve under a semantic core. Solid steel
     where a tool answered, rust into found advisories, copper into the
     model's claim, broken dashes where the chain was never made. */
  const seg = (a, b, dashed, color) => `<line x1="${a}" y1="3" x2="${b}" y2="3" stroke="#111317" stroke-width="5"/>
    <line x1="${a}" y1="3" x2="${b}" y2="3" stroke="${color}" stroke-width="${dashed ? 2 : 2.6}"
    ${dashed ? 'stroke-dasharray="4 8"' : ""}/>`;
  const steel = "#6d8a9c", grey = "#555b64";
  return `<svg class="wire" viewBox="0 0 1000 6" preserveAspectRatio="none" aria-hidden="true">
    ${seg(240, 340, false, steel)}${seg(340, 505, lookGap, lookGap ? grey : steel)}
    ${seg(505, 670, gap, gap ? grey : d.osv === "found" ? "#c05f47" : steel)}
    ${seg(670, 830, gap, gap ? grey : "#b9854e")}</svg>`;
}
/* The agent spine: model steps joined by a ribbon whose thickness is
   the recorded total tokens of each step. Logical order, not time. */
function spineSvg(r) {
  const xs = [0, 361, 721, 1000];
  const toks = STATIONS.map((st) => r.steps.find((x) => x.step === st.stepOf(r))?.usage.total_token_count || 0);
  const max = Math.max(...toks, 1);
  const h = toks.map((t) => Math.max(1.4, t / max * 8));
  const top = xs.map((x, i) => `${i ? "L" : "M"}${x} ${(14 - h[i]).toFixed(1)}`).join(" ");
  const bot = [...xs].reverse().map((x, j) => `L${x} ${(14 + h[3 - j]).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 1000 28" preserveAspectRatio="none" aria-hidden="true">
    <path d="${top} ${bot} Z" fill="#a8783f" opacity=".8"/></svg>`;
}
/* Visual weight comes only from the recorded evidence state of a
   case -- an advisory answer, a warning that truly names it, a call
   that never happened. It is not a risk score and never ordered by
   severity (no severity is in the data). Manifest numbers stay. */
const weightOf = (d) => (d.osv === "found" || d.warnings.length) ? "lead"
  : d.osv === "not_checked" ? "gap" : "quiet";
function caseGroups(r) {
  return [
    { id: "lead", label: "NEEDS A DECISION",
      why: (r.recorded ? "recorded answers" : "answers in this run") + " that need a decision", deps: r.deps.filter((d) => weightOf(d) === "lead") },
    { id: "gap", label: r.recorded ? "NEVER CHECKED" : "UNCHECKED",
      why: "the missing call, kept together", deps: r.deps.filter((d) => weightOf(d) === "gap") },
    { id: "quiet", label: "CHECKED · NONE FOUND",
      why: "OSV knew none for the exact pin", deps: r.deps.filter((d) => weightOf(d) === "quiet") },
  ].filter((g) => g.deps.length);
}
function buildCanvas(r) {
  const key = r ? r.id + ":" + (r.recorded ? "" : r.runId) : "empty";
  if (canvasKey === key && $("#strands")) return;
  canvasKey = key;
  const c = $("#canvas");
  /* A newly built canvas is PLACED, never animated in. The strands are
     absolutely positioned by transform, and layout() reads the canvas
     height before it sets those transforms; that read flushes style
     with every case still at transform:none, so with transitions live
     the first painted frame was all eight cases piled at the top of
     the canvas, travelling to their rows over .65s. Transitions stay
     off until the finished layout has been flushed (end of layout),
     so the first visible paint is already correct. Nothing is hidden
     and nothing waits: the content is there, in place. */
  c.classList.add("placing");
  if (!r) {
    c.innerHTML = `<div class="empty"><h1>No live run yet.</h1>
      <p>This is the live server, kept apart from the recorded runs. Nothing is
      drawn until a real <span class="mono">POST /api/run</span> answers, and a
      refusal is shown as it is.</p>
      <p class="mono" id="liveStatusLine" style="font-size:12px">${esc(liveStatusText())}</p>
      <button class="btn primary" id="emptyLive">New live run…</button></div>
      <span class="present-hint">Esc to leave presentation</span>`;
    $("#emptyLive").onclick = openLive;
    return;
  }
  const heads = STATIONS.map((st, i) => {
    const s = r.steps.find((x) => x.step === st.stepOf(r));
    const calls = st.id === "manifest" ? (r.fetchCall ? "1 tool call" : "no call recorded")
      : st.id === "registry" ? `${r.deps.flatMap((d) => d.lookup).length} lookup calls`
      : st.id === "advisories" ? `${r.deps.flatMap((d) => d.advisory).length} OSV calls · ${r.deps.filter((d) => d.osv === "not_checked").length} gaps`
      : `${r.warnings.length} plan-check warnings`;
    const maxTok = Math.max(...r.steps.map((x) => x.usage.total_token_count || 0), 1);
    return `<div class="station" data-st="${st.id}" style="left:${st.x}%"></div>
    <div class="station-head" data-st="${st.id}" style="left:${st.x}%;top:20px">
      <div class="no">0${i + 1}${s ? " · MODEL STEP " + s.step : ""}</div><h2>${st.label}</h2>
      <div class="what">${esc(s?.name || "")}</div>
      <div class="meta">${s ? esc(s.duration) + (s.usage.total_token_count ? " · " + fmt(s.usage.total_token_count) + " tok" : "") + "<br>" : ""}${esc(calls)}</div>
      ${s?.usage.total_token_count ? `<span class="tokbar" title="Recorded total tokens against the largest step"><i style="width:${Math.max(4, s.usage.total_token_count / maxTok * 100).toFixed(0)}%"></i></span>` : ""}
      <div class="tick"></div></div>`;
  }).join("");
  c.innerHTML = `<div id="world">
    <div class="canvas-head" id="canvasHead">
      <div class="head-main">
        <h1>${r.deps.length} dependencies.</h1>
        <div class="head-source">${esc(String(r.repo).split("/").pop())} · ${esc(r.manifestPath)}</div>
        <div class="head-note">${r.recorded ? "Grouped by recorded evidence, not risk" : "Grouped by evidence in this run, not risk"}</div></div>
      <div class="head-find">
        <p><b>${r.deps.filter((d) => d.osv === "found").length} with advisories.</b> ${r.deps.filter((d) => d.osv === "not_checked").length} ${r.recorded ? "were never checked" : "unchecked"}.</p>
        <div class="head-action">Select a case for evidence <span>→</span></div></div></div>
    <div class="spine" id="spine">${spineSvg(r)}<span class="spine-cap">agent spine · thickness = recorded tokens per model step</span></div>
    <div class="col-label" id="colLabel">CASE · SELECT TO INVESTIGATE</div>
    ${heads}
    <div id="groups">${caseGroups(r).map((g) => `<div class="group" data-group="${g.id}">
      <span class="g-label">${g.label}</span><span class="g-why">${g.deps.length} case${g.deps.length === 1 ? "" : "s"} · ${g.why}</span></div>`).join("")}</div>
    <div id="strands">${r.deps.map((d, i) => `
      <div class="strand w-${weightOf(d)}" data-case="${esc(d.name)}" data-osv="${d.osv}" data-weight="${weightOf(d)}" role="button" tabindex="0"
           aria-label="Investigate ${esc(d.name)}">
        ${wireHtml(d)}
        <div class="case"><span class="cno">${String(i + 1).padStart(2, "0")}</span>
          <div class="cid"><div class="nm">${esc(d.name)}</div>
          <div class="ver">${esc(d.declared)}${d.latest ? ` <span class="to">→ ${esc(d.latest)}</span>` : " · latest unknown"}</div>
          <div class="cflag">${flagOf(d)}</div></div></div>
        ${STATIONS.map((st) => pinHtml(r, d, st.id)).join("")}
        <div class="hit"></div>
      </div>`).join("")}</div>
    <div class="focus-head" id="focusHead"></div>
    <div class="stepnav" id="stepNav"></div>
    <div class="cards" id="cards"></div>
    <div id="drops"></div>
    <div class="band-label" id="bandLabel" style="opacity:0">OTHER CASES</div>
    <div id="gapBundle"></div>
    <div class="replay" id="replayBar"></div>
    <section class="territory" id="traceWorld" aria-label="Trace forensics, same canvas"></section>
    <section class="territory" id="diffWorld" aria-label="V1 V2 tokens, same canvas"></section>
    </div>
    <div class="cam" id="camCtl"><span class="cam-hint">drag to pan · scroll to zoom</span>
      <button id="camOut" aria-label="Zoom out">−</button>
      <button id="camFit">Fit</button>
      <button id="camIn" aria-label="Zoom in">+</button></div>
    <span class="present-hint">Esc to leave presentation</span>`;
  $("#camFit").onclick = () => fitCam();
  $("#camIn").onclick = () => zoomCam(1.18);
  $("#camOut").onclick = () => zoomCam(1 / 1.18);
  applyCam(true);
  c.querySelectorAll(".strand").forEach((el) => {
    el.onclick = () => focusCase(el.dataset.case);
    el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); focusCase(el.dataset.case); } };
  });
  /* Trace forensics and the token diff are territories of this same
     world, built once beside the cases. Changing mode flies the
     camera; it never destroys a case, a station, or a wire. A live
     run gets no recorded territory at all. */
  if (r.recorded) { renderTraceTerritory(); renderDiffTerritory(); }
}

/* ---------- evidence steps: the lineage of one case ---------- */
const EV = { verified: "VERIFIED", claim: "MODEL CLAIM",
  unsupported: "UNSUPPORTED", unchecked: "UNCHECKED" };
const evTag = (ev) => `<span class="evtag ${ev}"><i></i>${EV[ev]}</span>`;
function evidenceSteps(r, d) {
  const look = pickCall(d.lookup), osv = pickCall(d.advisory);
  const last = r.steps[r.steps.length - 1];
  const callFact = (c, tool) => !c ? `<b>no call</b> in this run`
    : c.status === "error" ? `<b>${esc(tool)}</b> failed · ${esc(c.error || "error")} · ${esc(c.duration)}`
    : `<b>${esc(tool)}</b> · step ${c.step ?? "—"} · ${esc(c.duration)}${c.cache ? " · cache hit" : ""}`;
  const repeats = (list) => list.length > 1
    ? `<br>${list.length} calls; the last ${pickCall(list).status === "error" ? "" : "successful "}one is shown` : "";
  const globalBad = r.warnings.filter((w) => !w.package && w.code === "unsupported_claim");
  return [
    { id: "manifest", k: "MANIFEST", ev: "verified",
      big: esc(d.declared),
      p: r.recorded ? `Line ${d.line} of 8 in the locked manifest. This exact pin is what every later call was about.`
        : `Declared in the manifest this run read${d.index ? `, dependency ${d.index} of ${r.deps.length}` : ""}.`,
      fact: `${callFact(r.fetchCall, "fetch_manifest")}<br>${esc(r.manifestPath)}${r.recorded ? `<br>commit <b>${esc(D.task.locked_commit.slice(0, 12))}…</b>` : ""}` },
    { id: "registry", k: "REGISTRY", ev: look && look.status !== "error" ? "verified" : "unchecked",
      big: d.latest ? esc(d.latest) + ` <small>latest</small>` : "unknown",
      p: !look ? "The registry was never asked about this package in this run."
        : look.status === "error" ? "The lookup failed, so there is no registry answer to build on. A failure is not a result."
        : r.recorded ? "Latest at the manual check on 13 Dec 2026. The recorded call exists; its payload was not saved. Latest is not safe."
        : "The registry answer in this run. Latest is not safe.",
      fact: callFact(look, "lookup_package") + repeats(d.lookup) },
    { id: "advisories", k: "ADVISORIES",
      ev: osv && osv.status !== "error" ? "verified" : "unchecked",
      big: !osv ? "not checked" : osv.status === "error" ? "call failed"
        : d.osv === "found" ? `${d.count ?? "?"} <small>found</small>` : "none found",
      p: !osv ? "No OSV call was made for this package. That is unknown, not safe — the gap in the wire is the evidence."
        : osv.status === "error" ? "The OSV call failed. Nothing about this version was established."
        : d.osv === "found" ? `Advisories exist for ${esc(d.declaredBare)} (${esc(d.idSource)}). No severity or risk score is in the data, so none is shown.`
        : `OSV knew no advisory for this exact version. That is not the same as safe.`,
      fact: callFact(osv, "check_advisories") + repeats(d.advisory)
        + (d.versionChecked ? `<br>version checked <b>${esc(d.versionChecked)}</b>` : "") },
    { id: "plan", k: "MODEL PLAN",
      ev: d.warnings.some((w) => w.code === "unsupported_claim") ? "unsupported" : "claim",
      big: d.row ? esc(d.row[2] || d.row[1] || "in plan") : "not named",
      p: d.row ? `The model wrote: \u201c${esc((d.row[4] || d.row[3] || "").slice(0, 180))}\u201d`
        : "This package has no row in the model's plan table.",
      fact: `<b>step ${last?.step ?? "—"}</b> · ${esc(last?.duration || "")}${last?.usage.total_token_count ? " · " + fmt(last.usage.total_token_count) + " tok" : ""}<br>${d.warnings.length} warning${d.warnings.length === 1 ? "" : "s"} name this case · ${globalBad.length} unsupported claim${globalBad.length === 1 ? "" : "s"} in the whole plan` },
  ];
}
function verdict(r, d) {
  if (d.osv === "found") return `${d.count ?? "Some"} advisories stand against ${d.declaredBare}. The calls are recorded; the upgrade itself is the model's claim, and no test suite was run.`;
  if (d.osv === "none") return `OSV was asked and knew nothing for ${d.declaredBare}. Everything beyond that — features, fixes, safety — would be a claim without a tool behind it.`;
  const c = pickCall(d.advisory);
  if (c && c.status === "error") return `The OSV call for ${d.name} failed in this run. The honest state is unknown, however current the version looks.`;
  return `Nobody asked OSV about ${d.name} in this run. The honest state is unknown, however current the version looks.`;
}

/* Progressive disclosure inside the selected card only: the primary
   evidence, not a second dashboard. */
function cardExtra(r, d, id) {
  if (id === "manifest" && r.recorded)
    return `<div class="mini-manifest">${D.manifest_recorded.lines.map((l, i) =>
      `<div class="${i + 1 === d.line ? "me" : ""}"><span>${i + 1}</span>${esc(l)}</div>`).join("")}</div>
      <p class="note">Eight lines as recorded; whitespace beyond them was not.</p>`;
  if (id === "registry" || id === "advisories") {
    const rows = r.deps.map((x) => [x, pickCall(id === "registry" ? x.lookup : x.advisory)])
      .filter(([, c]) => c?.durationMs && c.status !== "error");
    if (!rows.length) return `<p class="note">No ${id} call in this run at all.</p>`;
    const max = Math.max(...rows.map(([, c]) => c.durationMs));
    const ids = id === "advisories" && d.ids.length
      ? `<span class="x-label">ADVISORY IDS · ${esc(d.idSource.toUpperCase())}</span>
         <div class="id-grid">${d.ids.slice(0, 6).map((x) => `<span>${esc(x)}</span>`).join("")}</div>
         ${d.ids.length > 6 ? `<p class="note">+ ${d.ids.length - 6} more in Evidence details</p>` : ""}` : "";
    return ids + `<div class="mini-bars">${rows.map(([x, c]) =>
      `<div class="${x.name === d.name ? "me" : ""}"><span>${esc(x.name)}</span>
       <i><b style="width:${Math.max(2, c.durationMs / max * 100).toFixed(0)}%"></b></i><em>${esc(c.duration)}</em></div>`).join("")}</div>
      <p class="note">Successful call durations against the longest ${id === "registry" ? "lookup" : "OSV call"} — lengths, not positions.</p>`;
  }
  if (id === "plan")
    return d.row ? `<div class="mini-plan">${["Package", "Declared", "Latest", "Advisories", "Suggested"]
        .map((k, i) => d.row[i] ? `<div><span>${k}</span><p>${esc(d.row[i].slice(0, 220))}</p></div>` : "").join("")}</div>`
      : `<p class="note">No row to audit. The full plan is in the dossier.</p>`;
  return "";
}
/* Unselected cards still show their primary evidence, compactly:
   the recorded line, the call against its peers, the first advisory
   ids or the honest gap, the plan check for this case. */
function cardCompact(r, d, id) {
  if (id === "manifest") {
    const line = r.recorded && d.line ? D.manifest_recorded.lines[d.line - 1] : d.name + d.declared;
    return `<span class="x-label">RECORDED LINE</span><div class="x-mono">${esc(line)}</div>`;
  }
  if (id === "registry" || id === "advisories") {
    const c = pickCall(id === "registry" ? d.lookup : d.advisory);
    if (!c) return `<span class="x-label">TOOL RECORD</span><p class="note">No ${id === "registry" ? "lookup_package" : "check_advisories"} call for ${esc(d.name)} exists in this run. Unknown, not safe.</p>`;
    if (c.status === "error") return `<span class="x-label">TOOL RECORD</span><p class="note">The call failed (${esc(c.error || "error")}). A failure is not a result.</p>`;
    const rows = r.deps.map((x) => pickCall(id === "registry" ? x.lookup : x.advisory))
      .filter((x) => x?.durationMs && x.status !== "error");
    const max = Math.max(...rows.map((x) => x.durationMs), 1);
    const ids = id === "advisories" && d.ids.length
      ? `<div class="x-ids">${d.ids.slice(0, 3).map(esc).join("<br>")}${d.ids.length > 3 ? `<br><span>+ ${d.ids.length - 3} more in the dossier</span>` : ""}</div>` : "";
    return `<span class="x-label">CALL DURATION · VS LONGEST</span>
      <span class="x-bar"><i style="width:${Math.max(3, c.durationMs / max * 100).toFixed(0)}%"></i></span>
      <p class="note">${esc(c.duration)} · length, not position</p>${ids}`;
  }
  const w = d.warnings;
  return `<span class="x-label">PLAN CHECK · THIS CASE</span>` + (w.length
    ? w.slice(0, 2).map((x) => `<div class="warn"><span class="code">${esc(x.code)}</span><p>${esc(x.detail)}</p></div>`).join("")
    : `<p class="note">No warning names ${esc(d.name)}. Not proof the row is right.</p>`);
}
let focusLeaveTimer = null;
function renderFocus(r) {
  const d = depByName(r, state.focus), head = $("#focusHead"), cards = $("#cards"), nav = $("#stepNav");
  if (!head) return;
  clearTimeout(focusLeaveTimer);
  if (!d) {
    /* The room being left fades while the next one is already forming.
       Clearing this DOM in the click itself was half of the blank
       frames: the title and evidence vanished in one frame, the cases
       had been hidden for the crossing, and the camera then flew over
       what was left. Motion off still clears at once. */
    const clear = () => { if (state.focus) return;
      head.className = "focus-head"; cards.className = "cards"; nav.className = "stepnav";
      head.innerHTML = cards.innerHTML = nav.innerHTML = ""; };
    if (reducedMotion() || !cards.children.length) { clear(); return; }
    head.classList.remove("on"); cards.className = "cards leaving"; nav.classList.remove("on");
    focusLeaveTimer = setTimeout(clear, 170);
    return; }
  const steps = evidenceSteps(r, d);
  head.innerHTML = `
    <div class="crumb"><button id="backBtn">← Overview</button>
      <span>INVESTIGATION · CASE ${r.deps.indexOf(d) + 1} OF ${r.deps.length}</span></div>
    <h1>${esc(d.name)} ${flagOf(d)}</h1>
    <p class="sub">${esc(verdict(r, d))}</p>`;
  head.classList.add("on");
  $("#backBtn").onclick = () => focusCase(null);
  /* Evidence fields, not cards: each one hangs from its own socket
     on the case wire (the station x falls inside its column), ruled
     by a hairline, the selected one lit by its evidence colour. */
  /* One reading field at a time: the selected evidence gets the room,
     the other stations stay as quiet, selectable names and values. */
  const COLS = []; { let rail = 0;
    steps.forEach((_, i) => COLS.push(i === state.step
      ? "left:7%;width:48.5%;top:0;height:100%"
      : `left:64%;width:28%;top:${(rail++) * 132}px;height:122px`)); }
  /* After a spatial move the fields arrive once the case wire has, so
     the wire never travels through the evidence it is about to carry;
     a plain step change stays prompt. */
  const travelling = $("#canvas").classList.contains("travelling");
  /* 580ms is the layout clock itself. At 360ms a case rising from
     the context floor was still inside the evidence area, so its
     station labels were read through cards that had not finished
     fading in (measured on every settled case switch); evidence
     opens along a wire that has arrived, not one still crossing it */
  const d0 = travelling ? 0.58 : 0.02;
  /* a case-to-case move must not inherit the old fields' "on": the new
     evidence was born fully visible while its case was still crossing */
  const swap = !travelling && cards.children.length > 0;
  if (travelling) { cards.classList.remove("on", "leaving", "swap"); void cards.offsetHeight; }
  cards.innerHTML = steps.map((s, i) => `
    <button class="card${state.step === i ? " sel" : ""}" data-step="${i}" data-ev="${s.ev}"
      style="${COLS[i]};transition-delay:${d0 + i * 0.03}s,${d0 + i * 0.03}s,0s,0s,0s,0s" aria-pressed="${state.step === i}">
      <span class="k"><span>${s.k}</span><span class="no">0${i + 1}</span></span>
      <div class="big">${s.big}</div><p>${s.p}</p>
      <div class="fact">${s.fact}</div>
      <div class="extra${state.step === i ? "" : " compact"}">${state.step === i ? cardExtra(r, d, s.id) : cardCompact(r, d, s.id)}</div>
      ${state.lens ? evTag(s.ev) : ""}
    </button>`).join("");
  cards.classList.toggle("swap", swap);
  /* flush the new fields' starting style before "on": without it the
     browser could resolve them for the first time already on, so the
     evidence was born fully visible and the anchor wire travelled
     through it (review probe without a test sampler: selected field
     opacity 1 from the first frame; the sampler's own style reads
     had been hiding this) */
  void cards.offsetHeight;
  requestAnimationFrame(() => cards.classList.add("on"));
  cards.querySelectorAll(".card").forEach((el) => el.onclick = () => setStep(+el.dataset.step));
  nav.innerHTML = `<button class="btn" id="stepPrev" ${state.step === 0 ? "disabled" : ""}>←</button>
    <span class="where">${state.step + 1} / 4</span>
    <button class="btn" id="stepNext" ${state.step === 3 ? "disabled" : ""}>→</button>
    <button class="btn" id="inspectorBtn" aria-expanded="${state.inspector}">${state.inspector ? "Hide details" : "Evidence details"}</button>`;
  nav.classList.add("on");
  $("#stepPrev").onclick = () => setStep(state.step - 1);
  $("#stepNext").onclick = () => setStep(state.step + 1);
  $("#inspectorBtn").onclick = () => { state.inspector = !state.inspector;
    renderFocus(r); renderDossier(); $("#inspectorBtn")?.focus(); };
}
function setStep(i) {
  state.step = Math.max(0, Math.min(3, i));
  const r = run(); renderFocus(r); renderDossier(); layout(true);
  if (presentStage == null) flyTo(focusCam(), 300); /* camera follows the lineage */
}

function renderDossier() {
  const r = run(), box = $("#dossier");
  const d = state.mode === "investigate" ? depByName(r, state.focus) : null;
  if (!d || !state.inspector) { box.classList.remove("open"); box.innerHTML = ""; return; }
  const steps = evidenceSteps(r, d), s = steps[state.step];
  const globalW = r.warnings.filter((w) => !w.package);
  const lensP = {
    verified: steps.filter((x) => x.ev === "verified").map((x) => x.k.toLowerCase()).join(", ") || "nothing",
    claim: "the upgrade row and its wording",
    unsupported: [...d.warnings, ...globalW].filter((w) => w.code === "unsupported_claim").length
      ? `${[...d.warnings, ...globalW].filter((w) => w.code === "unsupported_claim").length} for this case or the whole plan, named below` : "none caught by the plan check",
    unchecked: steps.filter((x) => x.ev === "unchecked").map((x) => x.k.toLowerCase()).join(", ") || "no station in this case",
  };
  box.innerHTML = `<div class="dossier-in">
    <div class="k">CASE DOSSIER · ${r.recorded ? "RECORDED" : "LIVE"}</div>
    <h2>${esc(d.name)}</h2>
    <p class="lede">${esc(verdict(r, d))}</p>
    ${state.lens ? `<section class="d-sec"><h3>EVIDENCE LENS</h3>
      ${Object.keys(EV).map((ev) => `<div class="lens-row">${evTag(ev)}<p>${esc(lensP[ev])}</p></div>`).join("")}
      <p class="note" style="margin-top:10px">A deterministic plan check, not proof. No warnings would not prove the plan right.</p></section>` : ""}
    <section class="d-sec"><h3>SELECTED · ${s.k}</h3>
      <div class="kv"><span>State</span><b>${EV[s.ev]}</b></div>
      <div class="kv"><span>Declared</span><b>${esc(d.declared)}</b></div>
      <div class="kv"><span>Latest${r.recorded ? " at check" : ""}</span><b>${esc(d.latest || "unknown")}</b></div>
      <div class="kv"><span>Advisories</span><b>${d.osv === "found" ? d.count + " found" : d.osv === "none" ? "none found" : "not checked"}</b></div>
      <p class="note" style="margin-top:12px">${s.p}</p></section>
    ${d.ids.length ? `<section class="d-sec"><h3>ADVISORY IDS · ${esc(d.idSource.toUpperCase())}</h3>
      <div class="ids">${d.ids.map(esc).join("<br>")}</div>
      ${r.recorded && d.count > 10 ? `<p class="note" style="margin-top:10px">The agent tool returns at most 10; the full ${d.count} are the manual check.</p>` : ""}</section>` : ""}
    <section class="d-sec"><h3>PLAN CHECK · THIS RUN</h3>
      ${d.warnings.length ? d.warnings.map((w) => `<div class="warn"><span class="code">${esc(w.code)}</span><p>${esc(w.detail)}</p></div>`).join("")
        : `<p class="note">No warning names ${esc(d.name)}.</p>`}
      ${globalW.map((w) => `<div class="warn"><span class="code">${esc(w.code)} · whole plan</span><p>${esc(w.detail)}</p></div>`).join("")}
      <details><summary>The model's plan, verbatim</summary><pre class="plan">${esc(r.plan)}</pre></details></section>
    <section class="d-sec"><h3>TRACE</h3>
      <div class="kv"><span>Trace id</span><b>${esc(r.traceId || "none in this response")}</b></div>
      <div class="kv"><span>Run id</span><b>${esc(r.runId || "—")}</b></div>
      <div class="kv"><span>Root</span><b>${esc(r.rootLabel)}</b></div>
      <p class="note" style="margin-top:12px">${esc(r.note)} Span positions were not saved, so the stations stay logical.</p>
      ${r.recorded ? `<button class="btn" id="toTrace" style="margin-top:14px">Open trace forensics</button>` : ""}
    </section></div>`;
  box.classList.add("open");
  const t = $("#toTrace"); if (t) t.onclick = () => setMode("trace");
}

/* ---------- one world, three territories, one camera ----------
   Cases live at the origin; trace forensics and the token diff are
   laid out below them in the same coordinate space. Focus, replay,
   trace and presentation are camera moves plus re-layouts of the
   same elements -- no strand is ever rebuilt to change state. */
let TRACE_Y = 1200, DIFF_Y = 2400;
let laidFocus = null, travelAnchor = null, travelClock = 0;
let laidOverview = null, relayClock = 0;
/* The ghost and the annotations lift when the rows' own transitions
   finish, not when a 580ms timer set before the layout was flushed
   expires. The transitions could start after the timer did, and a
   zoom or Tools click mid-crossing retargeted the
   rows without moving it at all, so text faded back over rows still
   in motion (measured: CHECKED - NONE FOUND through click, and
   NEVER CHECKED through Werkzeug in a reset). Re-reading the actual
   transitions after every layout also means a layout that retargets
   nothing keeps the original finishing time. */
function whenRowsSettle(c, done) {
  const moves = [...c.querySelectorAll(".strand,.group,#gapBundle,.territory")]
    .flatMap((el) => el.getAnimations())
    .filter((a) => a instanceof CSSTransition
      && ["transform", "height", "left", "width", "top"].includes(a.transitionProperty));
  Promise.allSettled(moves.map((a) => a.finished)).then(done);
}
const strandY = {};   /* laid-out centre of each case, for the camera */
function positionTerritories(H, bottom = 0) {
  /* Detail is allowed to run past the frame, but not into the trace
     territory: at a fixed H + 220 the last Detail rows printed
     through "One trace held two runs" (measured at both sizes, and
     again on the way back to Evidence). The territories sit below
     whatever the cases actually occupy and move on the same 580ms
     clock as the rows. */
  TRACE_Y = Math.max(H + 220, bottom + 220); DIFF_Y = TRACE_Y + H + 320;
  const t = $("#traceWorld"), d = $("#diffWorld");
  if (t) { t.style.top = TRACE_Y + "px"; t.style.height = H + "px"; }
  if (d) { d.style.top = DIFF_Y + "px"; d.style.height = (H + 340) + "px"; }
}
function layout(keepFocusDom = false) {
  const r = run(), c = $("#canvas");
  buildCanvas(r);
  if (!r) { renderDossier(); return; }
  const H = c.clientHeight;
  positionTerritories(H, worldBottom);
  c.classList.toggle("zoom-map", state.zoom === "map" && !state.focus);
  c.classList.toggle("zoom-detail", state.zoom === "detail" && !state.focus);
  c.classList.toggle("lens-on", state.lens);
  const d = depByName(r, state.focus);
  c.classList.toggle("has-focus", !!d);
  /* Focus and unfocus re-form the room, and cases must pass each other
     (Flask returns from the floor past the case that was focused).
     The first fix hid every case's text and wire for the crossing,
     which traded the pile-up for a blank room: in the recorded video
     the selected case itself disappeared for about four tenths of a
     second. Now the case the person chose (or is leaving) is the
     anchor and never dims at all -- its wire, sockets and labels can
     be followed in every frame -- while the other cases drop to a
     ghost so their names cannot print through each other, and the
     heads and evidence crossfade around it. One 580ms clock, priced by the context cases' sideways travel. */
  const focusKey = d ? d.name : null;
  /* A placed canvas has nothing in transit. Without this, a resize
     mid-crossing (or a rebuilt canvas) landed the rows correctly but
     kept their text and wires hidden until the old crossing ran
     out (measured: 417ms of blank case text after the resize). */
  if (c.classList.contains("placing")) {
    travelClock++; relayClock++;
    c.classList.remove("travelling", "relaying");
  }
  if (focusKey !== laidFocus && !c.classList.contains("placing") && !reducedMotion()) {
    travelAnchor = focusKey || laidFocus;
    c.classList.add("travelling");
    /* the ghost lifts only when the layout transitions themselves
       finish (end of layout): lifting it at 480ms let a context name
       fade back past .35 while it was still crossing the anchor
       (review measured Flask-RESTful x gunicorn, 295px2 at 531ms
       leaving the unchecked case) */
  }
  laidFocus = focusKey;
  /* An overview re-layout (semantic zoom, the sheaf, Tools changing
     the frame height, a query or search opening the sheaf) moves
     every row on the 580ms clock, but Detail-only text used to
     appear in the click itself, at full size in rows still spaced
     for the layout being left: Flask's provenance printed through
     "14 found" for about 20 frames, and the sheaf button travelled
     through the values it was opening. Names, values and wires stay
     full and followable; annotations belong to a layout, so they
     leave in the click and return when that layout exists. */
  if (!d) {
    const sig = [state.zoom, state.gapOpen, H].join(":");
    if (laidOverview && sig !== laidOverview && !c.classList.contains("placing")
        && !c.classList.contains("travelling") && !reducedMotion()) {
      c.classList.add("relaying");
    }
    laidOverview = sig;
  }
  const gaps = r.deps.filter((x) => weightOf(x) === "gap");
  const bundled = !d && !state.gapOpen && gaps.length > 1;
  c.classList.toggle("gap-bundled", bundled);
  c.classList.toggle("replay-early", state.replay != null && state.replay < 2);
  const head = $("#canvasHead");
  /* coordinated heads: the old title is mostly gone before the new
     one is mostly here, and neither waits for the rows */
  head.style.transitionDelay = d ? "0s" : "0.08s"; /* after the focus title is gone */
  head.style.opacity = d ? 0 : 1;
  const cl = $("#colLabel"); if (cl) cl.style.opacity = d ? 0 : 1;
  const spine = $("#spine"); if (spine) spine.style.opacity = d ? 0 : 1;
  c.querySelectorAll(".station,.station-head").forEach((el) => {
    const i = STATIONS.findIndex((x) => x.id === el.dataset.st);
    el.classList.toggle("dim-station", state.replay != null && i > state.replay);
    el.style.opacity = d && el.classList.contains("station-head") ? 0 : "";
  });
  const els = [...c.querySelectorAll(".strand")];
  const bundle = $("#gapBundle");
  if (!d) {
    const top = state.zoom === "detail" ? (H < 820 ? 178 : 204)
      : H < 820 ? 178 : 214; /* the two-column head clears the first group */
    const base = state.zoom === "map" ? { lead: 84, gap: bundled ? 30 : 52, quiet: 60, label: 30 }
      : state.zoom === "detail" ? { lead: 150, gap: bundled ? 44 : 106, quiet: 98, label: 38 }
      : { lead: bundled ? 120 : 116, gap: bundled ? 46 : 82, quiet: bundled ? 108 : 84, label: 38 };
    const groups = caseGroups(r);
    const need = groups.reduce((a, g) => a + base.label + g.deps.length * base[g.id], 0);
    /* Detail is allowed to run past the frame; pan and Fit bring it back. */
    const fit = state.zoom === "detail" ? 1
      : Math.min(1.06, (H - top - 62) / Math.max(need, 1)); /* 62: camera controls never cover the last case */
    let y = top, gapTop = null, gapBottom = null;
    const byName = Object.fromEntries(els.map((el) => [el.dataset.case, el]));
    c.querySelectorAll(".group").forEach((el) => { el.style.opacity = state.replay != null && state.replay < 2 ? .22 : 1; });
    for (const g of groups) {
      const gl = c.querySelector(`[data-group="${g.id}"]`);
      if (gl) gl.style.transform = `translateY(${y}px)`;
      y += base.label * fit;
      if (g.id === "gap") gapTop = y;
      for (const dep of g.deps) {
        const el = byName[dep.name], h = base[g.id] * fit;
        el.className = "strand w-" + g.id + (queryMatch(r, dep) ? "" : " muted")
          + (bundled && g.id === "gap" ? " in-bundle" : "");
        el.style.height = h + "px"; el.style.left = ""; el.style.width = ""; el.style.right = "";
        el.style.transform = `translateY(${y}px)`;
        strandY[dep.name] = y + h / 2;
        el.querySelectorAll(".pin").forEach((pn, j) =>
          pn.classList.toggle("replay-hide", state.replay != null && j > state.replay));
        el.querySelector(".wire").style.opacity = state.replay != null ? .45 : 1;
        y += h;
      }
      if (g.id === "gap") gapBottom = y;
    }
    worldBottom = y;
    positionTerritories(H, worldBottom);
    $("#bandLabel").style.opacity = 0; $("#drops").innerHTML = "";
    /* The sheaf: five wires, five dashed sockets, one shared fact.
       The repetition is gone; "never checked, unknown, not safe" is
       said once, larger, and every case in it stays clickable and
       keyboard-reachable. */
    if (bundle && gaps.length > 1 && gapTop != null) {
      const anyMatch = gaps.some((x) => queryMatch(r, x));
      bundle.style.opacity = state.replay != null && state.replay < 2 ? .12 : anyMatch ? 1 : .16;
      bundle.style.pointerEvents = "none"; /* overlay only; its button re-enables itself in CSS */
      if (bundled) {
        bundle.className = "bundled";
        bundle.style.transform = `translateY(${gapTop}px)`;
        bundle.style.height = (gapBottom - gapTop) + "px";
        bundle.innerHTML = `<span class="bundle-bracket"></span>
          <div class="bundle-fact"><b>${gaps.length}</b><div>
            <strong>${r.recorded ? "never checked" : "unchecked"}</strong>
            <small>no OSV answer in this run<br>unknown, not safe</small></div></div>
          <button class="bundle-btn" id="gapOpenBtn" aria-expanded="false">Show the ${gaps.length} ↓</button>`;
      } else {
        bundle.className = "open";
        /* the button ends above the first open row, whatever the
           fit did to the label band: anchored to the label it
           covered Flask-Cors' plan value once settled with Tools
           open at 1440, because the band shrank and the button
           did not */
        bundle.style.transform = `translateY(${gapTop - 41}px)`;
        bundle.style.height = "36px";
        bundle.innerHTML = `<button class="bundle-btn" id="gapOpenBtn" aria-expanded="true">Show less ↑</button>`;
      }
      $("#gapOpenBtn").onclick = () => { state.gapOpen = !state.gapOpen; layout(); };
    } else if (bundle) { bundle.innerHTML = ""; bundle.style.pointerEvents = "none"; }
  } else {
    if (bundle) { bundle.style.opacity = 0; bundle.style.pointerEvents = "none"; }
    c.querySelectorAll(".group").forEach((el) => { el.style.opacity = 0; });
    /* Spatial focus: the case itself rises to the middle of the room
       and grows; its evidence opens along its own wire, stem by stem.
       The other cases become the floor of the room, still clickable. */
    const focusY = H < 820 ? 144 : 200;
    const strandH = H < 820 ? 80 : 98;
    const others = r.deps.filter((x) => x.name !== d.name);
    const rowH = 34;
    const bandTop = H - 58;
    els.forEach((el) => {
      const name = el.dataset.case;
      el.querySelectorAll(".pin").forEach((pn) => pn.classList.remove("replay-hide"));
      el.querySelector(".wire").style.opacity = 1;
      if (name === d.name) {
        el.className = "strand focused"; el.style.height = strandH + "px";
        el.style.left = ""; el.style.width = ""; el.style.right = "";
        el.style.transform = `translateY(${focusY}px)`;
        strandY[name] = focusY + strandH / 2;
        el.querySelectorAll(".pin").forEach((pn, j) =>
          pn.classList.toggle("pin-sel", j === state.step));
      } else {
        el.className = "strand context"; el.style.height = rowH + "px";
        const oi = others.findIndex((x) => x.name === name);
        el.style.left = (7 + oi * (85 / Math.max(others.length, 1))) + "%";
        el.style.width = (85 / Math.max(others.length, 1)) + "%"; el.style.right = "auto";
        el.style.transform = `translateY(${bandTop}px)`;
        strandY[name] = bandTop + rowH / 2;
      }
    });
    const bl = $("#bandLabel");
    bl.style.opacity = 1; bl.style.top = (bandTop - 24) + "px";
    $("#focusHead").style.top = "22px";
    const fieldsTop = focusY + strandH + (H < 820 ? 14 : 20);
    const cards = $("#cards");
    cards.style.top = fieldsTop + "px";
    cards.style.height = Math.max(200, bandTop - 34 - fieldsTop) + "px";
    cards.style.maxHeight = cards.style.height;
    const nav = $("#stepNav");
    nav.style.top = "26px"; nav.style.right = "36px";
    $("#drops").innerHTML = STATIONS.map((st, i) =>
      `<div class="drop${state.step === i ? " on" : ""}" style="left:${st.x}%;top:${focusY + strandH / 2 + 14}px;height:16px"></div>`).join("");
  }
  els.forEach((el) => el.classList.toggle("anchor", el.dataset.case === travelAnchor));
  if (!keepFocusDom) renderFocus(r);
  renderReplay(r);
  renderStatus();
  if ((c.classList.contains("travelling") || c.classList.contains("relaying"))
      && !c.classList.contains("placing")) {
    void c.offsetHeight;   /* start the transitions this layout made */
    if (c.classList.contains("travelling")) {
      /* transition:opacity 0s does not stop a fade already running
         when the target is unchanged. A case clicked just after the
         previous crossing lifted was still fading back from the
         ghost, so its wire, name and plates stayed on that 180ms
         fade although it was both focused and the anchor (measured
         wire .439, name .262, 2 clear texts at 200ms). Cancel only
         the anchor/focused opacity fades; its movement is untouched. */
      els.filter((el) => el.classList.contains("anchor") || el.classList.contains("focused"))
        .forEach((el) => el.getAnimations({ subtree: true })
          .filter((a) => a instanceof CSSTransition && a.transitionProperty === "opacity")
          .forEach((a) => a.cancel()));
      const clock = ++travelClock;
      whenRowsSettle(c, () => { if (clock === travelClock) c.classList.remove("travelling"); });
    }
    if (c.classList.contains("relaying")) {
      const clock = ++relayClock;
      whenRowsSettle(c, () => { if (clock === relayClock) c.classList.remove("relaying"); });
    }
  }
  if (c.classList.contains("placing")) {
    void c.offsetHeight;   /* flush the finished layout, then motion may live again */
    c.classList.remove("placing");
  }
}
function focusCase(name) {
  stopReplay(false);
  if (name && state.mode !== "investigate") { state.mode = "investigate"; renderChrome(); }
  state.focus = name;
  if (name) { const r = run(), d = depByName(r, name);
    state.step = d && (d.advisory.length || d.osv === "not_checked") ? 2 : 1; }
  layout(); renderDossier();
  /* The camera leans into the room instead of resetting: a small,
     continuous push toward the selected station, home again on exit. */
  flyTo(name ? focusCam() : { x: 0, y: 0, k: 1 }, 360);
}
function focusCam() {
  return { x: 0, y: 0, k: 1 }; /* focus changes content, not orientation */
}

/* ---------- replay: recorded logical order, user-paced ---------- */
function startReplay() {
  state.focus = null; state.replay = 0; layout(); renderDossier(); flyTo({ x: 0, y: 0, k: 1 }, 640);
  clearInterval(state.replayTimer);
  state.replayTimer = setInterval(() => {
    if (state.replay == null || state.replay >= 3) { clearInterval(state.replayTimer); return; }
    state.replay++; layout();
  }, 1700);
}
function stopReplay(redraw = true) {
  clearInterval(state.replayTimer); state.replayTimer = null;
  if (state.replay != null) { state.replay = null; if (redraw) layout(); }
}
function renderReplay(r) {
  const bar = $("#replayBar"); if (!bar) return;
  if (state.replay == null || !r) { bar.className = "replay"; bar.innerHTML = ""; return; }
  const st = STATIONS[state.replay];
  const s = r.steps.find((x) => x.step === st.stepOf(r));
  const facts = [
    r.fetchCall ? `fetch_manifest · ${r.fetchCall.duration} · ${r.deps.length} dependencies` : "no fetch call recorded",
    `${r.deps.flatMap((d) => d.lookup).length} registry lookups`,
    `${r.deps.flatMap((d) => d.advisory).length} OSV calls · ${r.deps.filter((d) => d.osv === "not_checked").length} unchecked`,
    `the plan · ${r.warnings.length} plan-check warnings`];
  bar.className = "replay on";
  bar.innerHTML = `<button class="btn" id="rPrev" ${state.replay === 0 ? "disabled" : ""}>←</button>
    <div class="r-step">${s ? "Step " + s.step + " · " : ""}${esc(s?.name || st.label)}
      <small>${esc(facts[state.replay])}${s ? " · " + esc(s.duration) : ""} · logical order, not a timeline</small></div>
    <div class="dots">${STATIONS.map((x, i) =>
      `<button data-r="${i}" class="${i <= state.replay ? "on" : ""}" aria-label="Replay ${x.label}"></button>`).join("")}</div>
    <button class="btn" id="rNext" ${state.replay === 3 ? "disabled" : ""}>→</button>
    <button class="btn" id="rExit">Exit</button>`;
  const go = (i) => { clearInterval(state.replayTimer);
    state.replay = Math.max(0, Math.min(3, i)); layout(); };
  $("#rPrev").onclick = () => go(state.replay - 1);
  $("#rNext").onclick = () => go(state.replay + 1);
  $("#rExit").onclick = () => stopReplay();
  bar.querySelectorAll("[data-r]").forEach((b) => b.onclick = () => go(+b.dataset.r));
}

/* ---------- trace forensics: real root clocks, nothing invented ---------- */
function traceView() {
  const p = D.original_pair, demo = D.demo_run;
  const t0 = Date.parse(p.v1.sentry.root_start_utc);
  const v1End = t0 + p.v1.sentry.root_duration_s * 1000;
  const v2Start = Date.parse(p.v2.sentry.root_start_utc);
  const t1 = Date.parse(p.v2.sentry.root_end_utc);
  const x = (t) => ((t - t0) / (t1 - t0) * 100).toFixed(2) + "%";
  const w = (a, b) => ((b - a) / (t1 - t0) * 100).toFixed(2) + "%";
  const idle = ((v2Start - v1End) / 1000).toFixed(1);
  const sel = state.traceSel;
  const details = {
    v1: [["ROOT START", p.v1.sentry.root_start_utc], ["ROOT DURATION", "7.641021013s"],
      ["RUN ID IN SPAN", "no — not recorded there"], ["TOOL SHAPE", "sequential"]],
    v2: [["ROOT START", p.v2.sentry.root_start_utc], ["ROOT DURATION", "4700.310946ms"],
      ["ROOT SPAN", p.v2.sentry.root_span_id], ["LOOKUPS", p.v2.sentry.lookup_shape]],
    demo: [["ROOT", demo.sentry.root_start_utc], ["DURATION", "4801.285982ms"],
      ["SPANS / ISSUES", demo.sentry.span_count + " / " + demo.sentry.issues],
      ["APP RUN ID", demo.sentry.app_run_id]],
  };
  const detail = (id) => sel === id ? `<div class="detail">${details[id].map(([k, v]) =>
    `<div><span>${k}</span><b>${esc(v)}</b></div>`).join("")}</div>` : "";
  const ticks = [];
  for (let t = Math.ceil(t0 / 60000) * 60000; t < t1; t += 60000)
    ticks.push(`<span class="tick-m" style="left:${x(t)}">${new Date(t).toISOString().slice(11, 16)}Z</span>`);
  return `<div class="view" id="traceView">
    <div class="view-head"><div>
    <div class="k">DEEP ENGINEERING · TRACE · RECORDED</div>
    <h1>One trace held two runs.</h1></div>
    <p class="lede">The dashboard said 5.15 minutes. Almost all of it was nobody
    running anything: two short roots, minutes apart, sharing one trace id.
    This axis is real clock time, because root starts and durations were saved.
    Individual span positions were not, so no span is placed here.</p></div>
    <section class="trace-box fault" id="traceShared">
      <div class="trace-id"><span class="flag found">SHARED TRACE</span>
        <b>${esc(p.shared_trace_id)}</b><span>1 trace row · 2 agent runs · 66 spans for both · 5.15min is not latency</span></div>
      <div class="axis">
        <span class="t0">15:40:31.069Z</span><span class="t1" style="right:0">15:45:40.090Z</span>
        <div class="line"></div>${ticks.join("")}
        <div class="idle" style="left:${x(v1End)};width:${w(v1End, v2Start)}"></div>
        <div class="idle-cap" style="left:50%"><b>${idle}s</b><span>idle between roots, from the saved root clocks</span></div>
        <button class="root${sel === "v1" ? " sel" : ""}" data-trace="v1" style="left:${x(t0)};width:${w(t0, v1End)}" aria-label="Inspect v1 root"></button>
        <button class="root steel${sel === "v2" ? " sel" : ""}" data-trace="v2" style="left:${x(v2Start)};width:${w(v2Start, t1)}" aria-label="Inspect v2 root"></button>
        <div class="root-cap" style="left:0"><b>v1 root</b> · 7.641021013s</div>
        <div class="root-cap" style="right:0;text-align:right"><b>v2 root</b> · 4700.310946ms</div>
      </div>
      ${detail("v1")}${detail("v2")}
      <p class="note" style="margin-top:16px">${esc(p.shared_trace_note)} The shared row does not.</p>
    </section>
    <section class="trace-box" id="traceDemo">
      <div class="trace-id"><span class="flag none">AFTER THE TRACE-BOUNDARY FIX</span>
        <b>${esc(demo.sentry.trace_id)}</b><span>recorded demo, 14 Dec 2026 WIB · its own trace</span></div>
      <div class="axis demo-axis">
        <span class="t0">${esc(demo.sentry.root_start_utc)}</span>
        <span class="t1" style="right:0">${esc(demo.sentry.root_end_utc)}</span>
        <div class="line"></div>
        <button class="root steel${sel === "demo" ? " sel" : ""}" data-trace="demo" style="left:0;width:100%" aria-label="Inspect demo root"></button>
        <div class="root-cap" style="left:0"><b>one root</b> · 4801.285982ms · 33 spans · 0 issues — span positions inside were not saved, so none are drawn</div>
      </div>
      <div class="detail">
        <div><span>RESPONSE RUN ID</span><b>${esc(demo.response.run_id)}</b></div>
        <div><span>APP.RUN_ID IN TRACE</span><b>${esc(demo.sentry.app_run_id)}</b></div>
        <div><span>MATCH</span><b class="${demo.response.run_id === demo.sentry.app_run_id ? "match" : ""}">${demo.response.run_id === demo.sentry.app_run_id ? "exact ✓" : "no"}</b></div>
        <div><span>OVERLAP, AS SAVED</span><b>8 lookups · 3 advisory checks</b></div>
      </div>
      ${detail("demo")}
      <p class="note" style="margin-top:16px">What this proves: the demo run landed in its own trace with a matching run id.
      It is one recorded run after the fix, not a proof about every future run, and the original pair stays shared in history.</p>
    </section></div>`;
}

/* ---------- v1/v2 diff + token flow, one pair only ---------- */
function ribbon(steps, y, color, max) {
  const xs = [130, 550, 970, 1390];
  const h = steps.map((s) => Math.max(3, s.usage.prompt_token_count / max * 46));
  const edge = (sign) => xs.map((px, i) => [px, y + sign * h[i]]);
  const path = (pts) => pts.map(([px, py], i) => `${i === 0 ? "M" : "L"}${px} ${py.toFixed(1)}`).join(" ");
  const top = edge(-1), bot = edge(1).reverse();
  return `<path d="${path(top)} L${bot[0][0]} ${bot[0][1]} ${path(bot).replace(/^M[\d.]+ [\d.]+/, "")} Z"
    fill="${color}" opacity=".5"/>` +
    steps.map((s, i) => `<g>
      <line x1="${xs[i]}" y1="${y - h[i] - 7}" x2="${xs[i]}" y2="${y + h[i] + 7}" stroke="${color}" stroke-width="1.4"/>
      <text x="${xs[i]}" y="${y - h[i] - 14}" text-anchor="middle" fill="#edeae3" font-family="Geist Mono" font-size="13">${fmt(s.usage.prompt_token_count)}</text>
      <text x="${xs[i]}" y="${y + h[i] + 24}" text-anchor="middle" fill="#7c786f" font-family="Geist Mono" font-size="10.5">+${fmt(s.usage.candidates_token_count)} out</text></g>`).join("");
}
function diffView() {
  const a = recordedRun("v1"), b = recordedRun("v2"), p = D.original_pair;
  const max = Math.max(...a.steps.map((s) => s.usage.prompt_token_count));
  const i = state.diffStep - 1, sa = a.steps[i], sb = b.steps[i];
  return `<div class="view" id="diffView">
    <div class="view-head"><div>
    <div class="k">DEEP ENGINEERING · TOKENS · ONE PAIR · RECORDED</div>
    <h1>The context is the story.</h1></div>
    <p class="lede">Same locked task, same tools, one run per harness. v1 carries most of
    each registry response back to the model; v2 trims tool results to the fields the plan
    needs. Ribbon thickness is recorded prompt tokens — watch step 3.</p></div>
    <section class="flow">
      <div class="ribbon-wrap"><svg viewBox="0 0 1500 296" width="100%" role="img" aria-label="Prompt token flow, v1 above, v2 below">
        ${[130, 550, 970, 1390].map((px, j) => `<line x1="${px}" y1="18" x2="${px}" y2="278" stroke="#24262c"/>
          <text x="${px}" y="14" text-anchor="middle" fill="#7c786f" font-family="Geist Mono" font-size="10.5">STEP ${j + 1}</text>`).join("")}
        <text x="0" y="96" fill="#e0a05c" font-family="Geist Mono" font-size="14" font-weight="600">v1</text>
        <text x="0" y="224" fill="#9cc2d8" font-family="Geist Mono" font-size="14" font-weight="600">v2</text>
        ${ribbon(a.steps, 92, "#c07c3e", max)}${ribbon(b.steps, 220, "#6d93a8", max)}
      </svg></div>
      <div class="step-pick"><span class="q-label" style="font-size:10px;letter-spacing:.18em;color:var(--faint)">INSPECT</span>
        ${a.steps.map((s) => `<button class="chip" data-dstep="${s.step}" aria-pressed="${state.diffStep === s.step}">Step ${s.step} · ${esc(s.name)}</button>`).join("")}</div>
      <div class="detail">
        <div><span>STEP ${sa.step} · V1</span><b>${esc(sa.duration)}<br>${fmt(sa.usage.prompt_token_count)} + ${fmt(sa.usage.candidates_token_count)} tok</b></div>
        <div><span>STEP ${sb.step} · V2</span><b>${esc(sb.duration)}<br>${fmt(sb.usage.prompt_token_count)} + ${fmt(sb.usage.candidates_token_count)} tok</b></div>
        <div><span>PROMPT DIFFERENCE</span><b>${sa.usage.prompt_token_count === sb.usage.prompt_token_count ? "identical" : fmt(Math.abs(sa.usage.prompt_token_count - sb.usage.prompt_token_count)) + " fewer in v2"}</b></div>
        <div><span>READ IT CAREFULLY</span><b style="font-family:var(--sans);font-size:12.5px">${state.diffStep === 1
          ? "Same tokens, different model latency. The model varies on its own."
          : state.diffStep === 4 ? "v1 had 9,783 cached input tokens here."
          : "One run each. v1 always ran first."}</b></div>
      </div>
    </section>
    <div class="diff-grid">
      <div><h3>THIS PAIR ONLY</h3>
        <div class="kv"><span>Root v1 → v2</span><b>7.641021013s → 4700.310946ms</b></div>
        <div class="kv"><span>Shorter</span><b>2.940710067s · 38.5% of v1</b></div>
        <div class="kv"><span>Total tokens</span><b>28,277 → 8,029</b></div>
        <div class="kv"><span>Fewer</span><b>20,248 · 71.6% of v1</b></div>
        <div class="kv"><span>Tool calls</span><b>12 → 12 · 0 failures both</b></div>
        <div class="kv"><span>Displayed span cost sum</span><b>$0.008031 → $0.004534</b></div>
        <p class="note" style="margin-top:10px">Sum of displayed span costs, not a trace total and not a bill.</p></div>
      <div><h3>TOOL SHAPE</h3>
        <p class="lede" style="font-size:13.5px">v1 ran calls one after another. In v2 the 8 lookups
        ran on 4 threads in 2 waves inside a saved window, and the 3 advisory checks overlapped.</p>
        <div class="kv" style="margin-top:14px"><span>v2 lookup window</span><b>15:45:36.872Z → .960Z</b></div>
        <div class="kv"><span>v2 advisory window</span><b>15:45:37.755Z → 38.179Z</b></div>
        <p class="note" style="margin-top:10px">Whole tool wall time for either run was not saved.</p></div>
      <div><h3>WHY THIS IS NOT A BENCHMARK</h3>
        ${p.differences_this_pair_only.confounds.map((c) => `<p class="confound">${esc(c)}</p>`).join("")}</div>
    </div></div>`;
}
/* Territories are rendered once into the world and only re-rendered
   when their own selection changes. The cases above them are never
   touched, so identity, camera and selection stay continuous. */
function renderTraceTerritory() {
  const host = $("#traceWorld"); if (!host) return;
  host.innerHTML = traceView();
  host.querySelector(".view")?.classList.add("on");
  host.querySelectorAll("[data-trace]").forEach((b) => b.onclick = () => {
    state.traceSel = b.dataset.trace; renderTraceTerritory();
    /* the inspect row makes the territory taller; if that pushes the
       closing note past the frame, settle back to a fitted camera */
    const c = $("#canvas").getBoundingClientRect();
    const v = host.querySelector(".view")?.getBoundingClientRect();
    if (state.mode === "trace" && presentStage == null && v && v.bottom > c.bottom + 1)
      flyTo(territoryCam("trace"), 450); });
}
function renderDiffTerritory() {
  const host = $("#diffWorld"); if (!host) return;
  host.innerHTML = diffView();
  host.querySelector(".view")?.classList.add("on");
  host.querySelectorAll("[data-dstep]").forEach((b) => b.onclick = () => {
    state.diffStep = +b.dataset.dstep; renderDiffTerritory(); });
}

/* ---------- live: the same client, the same honest outcomes ---------- */
const runClient = window.PatchTraceRunClient.create({
  fetch: (url, options) => fetch(url, options), storage: sessionStorage });
function sessionId() {
  let id = sessionStorage.getItem("patchtrace-session");
  if (!id) {
    id = (crypto.randomUUID && crypto.randomUUID())
      || "s-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
    try { sessionStorage.setItem("patchtrace-session", id); } catch (_) {}
  }
  return id;
}
const liveStatusText = () => state.live.statusError
  || (state.live.status ? `Gemini ${state.live.status.gemini?.label || "unknown"} · Sentry ${state.live.status.sentry?.label || "unknown"} · model ${state.live.status.model || "unknown"}`
    : "loading /api/status…");
async function loadLiveStatus() {
  try {
    const r = await fetch("/api/status");
    if (!r.ok) throw new Error("HTTP " + r.status);
    state.live.status = await r.json(); state.live.statusError = null;
  } catch (_) {
    state.live.status = null;
    state.live.statusError = "Server unreachable: /api/status did not answer. Nothing about the live server is claimed.";
  }
  const line = $("#liveStatusLine"); if (line) line.textContent = liveStatusText();
}
function openLive() {
  const f = state.live.form, running = state.live.phase === "running";
  const pending = runClient.pendingFields();
  if (pending && !running) { f.repo = pending.repo; f.manifest_path = pending.manifest_path; f.harness = pending.harness; }
  const sheet = $("#liveSheet");
  sheet.hidden = false;
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-label="New live run">
    <div class="k" style="font-size:10.5px;letter-spacing:.24em;color:var(--sage)">LIVE SERVER · SEPARATE FROM RECORDED</div>
    <h2 style="margin-top:8px">Run the review for real.</h2>
    <p class="lede" id="liveStatusLine">${esc(liveStatusText())}</p>
    <p class="lede">One run at a time, an idempotency key per intended run, 6 runs per
    10 minutes per address, a 240 second server deadline. It spends the server owner's
    Gemini quota when credentials are set; without them the server refuses.</p>
    <form id="runForm" novalidate>
      <div class="field"><label for="fRepo">REPOSITORY · OWNER/REPO</label>
        <input id="fRepo" value="${esc(f.repo)}" autocomplete="off" spellcheck="false" ${running ? "disabled" : ""}></div>
      <div class="field"><label for="fManifest">MANIFEST PATH</label>
        <input id="fManifest" value="${esc(f.manifest_path)}" autocomplete="off" spellcheck="false" ${running ? "disabled" : ""}></div>
      <div class="field"><label>HARNESS</label><div class="seg" style="display:inline-flex">
        ${["v1", "v2"].map((h) => `<button type="button" data-harness="${h}" aria-pressed="${f.harness === h}">${h}</button>`).join("")}</div></div>
      <div class="actions">
        <button class="btn primary" id="runSubmit" type="submit" ${running ? "disabled" : ""}>${running ? "Running…" : "Run the review"}</button>
        ${running ? `<button type="button" class="btn" id="runCancel">Stop waiting</button>` : ""}
        <button type="button" class="btn" id="liveClose">Close</button>
      </div>
    </form>
    <div id="runOut" aria-live="polite">${state.live.message
      ? `<div class="run-out${state.live.message.err ? " err" : ""}">${state.live.message.html}</div>` : ""}</div>
  </div>`;
  $("#liveClose").onclick = () => { sheet.hidden = true; };
  sheet.onclick = (e) => { if (e.target === sheet) sheet.hidden = true; };
  $("#fRepo").oninput = (e) => { f.repo = e.target.value; };
  $("#fManifest").oninput = (e) => { f.manifest_path = e.target.value; };
  sheet.querySelectorAll("[data-harness]").forEach((b) => b.onclick = () => {
    f.harness = b.dataset.harness;
    sheet.querySelectorAll("[data-harness]").forEach((x) =>
      x.setAttribute("aria-pressed", x.dataset.harness === f.harness)); });
  const cancel = $("#runCancel"); if (cancel) cancel.onclick = () => runClient.cancel();
  $("#runForm").onsubmit = submitLive;
  loadLiveStatus();
}
const SAME_KEY_ADVICE = "Wait, then press Run the review again with these same fields. "
  + "This page kept the same idempotency key, so if the server has that run it returns "
  + "that run instead of starting a new one. Do not change the fields or open a new tab "
  + "to try again, and check Sentry too, if it is configured.";
let elapsedTimer = null;
async function submitLive(e) {
  e.preventDefault();
  if (state.live.phase === "running") return;
  const f = state.live.form;
  const fields = { repo: f.repo.trim(), manifest_path: f.manifest_path.trim(),
    harness: f.harness, session_id: sessionId() };
  state.live.phase = "running"; state.live.startedAt = Date.now();
  const tick = () => {
    const s = Math.round((Date.now() - state.live.startedAt) / 1000);
    state.live.message = { err: false, html: `Running on the server — ${s}s so far. `
      + `The server stops a run at 240s; this page waits 270s. \u201cStop waiting\u201d only stops this page.` };
    const out = $("#runOut");
    if (out) out.innerHTML = `<div class="run-out">${state.live.message.html}</div>`;
  };
  tick(); openLive();
  elapsedTimer = setInterval(tick, 1000);
  const outcome = await runClient.submit(fields);
  clearInterval(elapsedTimer); elapsedTimer = null;
  state.live.phase = "idle";
  const d = outcome.data || {};
  const code = (x) => `<span class="code">${esc(x)}</span> `;
  if (outcome.kind === "success") {
    state.live.result = d;
    state.live.message = { err: false, html: `<b>Live run finished${outcome.replayed ? " (the server returned the remembered run for this key — no second run was made)" : ""}.</b><br>`
      + `<span class="mono" style="font-size:12px">run_id ${esc(d.run_id)} · ${d.model_steps} model steps · tools ${d.tool_calls}/${d.tool_calls_requested} · failures ${d.tool_failures} · wall ${d.wall_seconds}s${d.sentry_trace_id ? " · trace " + esc(d.sentry_trace_id) : " · no Sentry trace id"}</span>` };
    $("#liveSheet").hidden = true;
    setRun("live");
  } else if (outcome.kind === "in_progress") {
    state.live.message = { err: true, html: code("409 " + (d.code || "run_in_progress"))
      + esc(d.error || "A run is already in progress on this server.")
      + (d.run_id ? ` <span class="mono">run_id ${esc(d.run_id)}</span> ` : " ") + esc(SAME_KEY_ADVICE) };
    openLive();
  } else if (outcome.kind === "unknown") {
    const why = outcome.reason === "cancelled"
      ? "You stopped waiting. The server was not told and may still be running this run; cancelling here does not cancel it there."
      : outcome.reason === "timeout"
      ? "This page gave up after 270 seconds (the server deadline is 240, plus 30 for its answer). The server may still have finished and remembered the run."
      : outcome.reason === "http"
      ? `Outcome unknown (HTTP ${outcome.status} with no run id from the server). A proxy may have closed the request while the server kept running.`
      : "Outcome unknown: the connection was lost, so this page cannot tell whether the server received or finished the run.";
    state.live.message = { err: true, html: `<b>Outcome unknown.</b> ${esc(why)} ${esc(SAME_KEY_ADVICE)}` };
    openLive();
  } else {
    const noRun = [400, 413, 415, 422, 429, 503].includes(outcome.status) || d.code === "run_not_started";
    state.live.message = { err: true, html: code(`${outcome.status}${d.code ? " " + d.code : ""}`)
      + esc(d.error || `Server answered HTTP ${outcome.status}.`)
      + (d.run_id ? ` <span class="mono">run_id ${esc(d.run_id)}</span>` : "")
      + (noRun ? "" : " Model quota may already have been spent.") };
    openLive();
  }
  loadLiveStatus();
}

/* ---------- camera: pan, zoom, fit (the canvas is a space) ---------- */
let cam = { x: 0, y: 0, k: 1 };
let camAnim = null;
const reducedMotion = () => state.motionOff || matchMedia("(prefers-reduced-motion: reduce)").matches;
function applyCam() {
  const w = $("#world"); if (!w) return;
  w.style.transition = "none";
  w.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.k})`;
}
/* One continuous camera. Every state change -- focus, evidence step,
   semantic zoom, trace, diff, presentation -- interpolates pan and
   zoom from wherever the camera actually is. It never cuts and never
   resets; reduced motion lands instantly, which is the honest
   equivalent. Long flights pull back slightly at mid-flight, the way
   a camera operator reframes, then settle. */
function flyTo(target, dur = 760) {
  if (camAnim) cancelAnimationFrame(camAnim);
  camAnim = null;
  if (reducedMotion() || dur <= 0) { cam = { ...target }; applyCam(); return; }
  const from = { ...cam };
  const dist = Math.hypot(target.x - from.x, target.y - from.y);
  const dip = 0; /* calm: the camera travels, it never swoops */
  /* The clock starts at the first painted frame, not at the call:
     if that frame is delayed (a heavy layout, a busy main thread),
     the camera must not open part-way through its flight in one cut. */
  let t0 = null, last = null;
  const tick = (now) => {
    /* Motion off (or reduced motion) turned on mid-flight lands the
       camera at once; it used to keep flying to the end of the trip
       (review measured -159px to -551px after the click) */
    if (reducedMotion()) { cam = { ...target }; camAnim = null; applyCam(); return; }
    if (t0 === null) t0 = now;
    /* a stalled frame must not become a cut either: if the main
       thread was busy, the flight clock pauses for the stall
       instead of opening the next painted frame far along it
       (measured 7.85px/ms leaving presentation in a busy VM).
       The allowance is one frame plus jitter, not two frames:
       34ms let a busy VM paint two frames of the home flight at
       once, 6.11 and 6.71px/ms in two audit runs although the
       flight itself peaks at 3.5px/ms. */
    if (last !== null && now - last > 24) t0 += now - last - 24;
    last = now;
    const q = Math.max(0, Math.min(1, (now - t0) / dur));
    /* sine, not cubic: the cubic peaked at three times the average
       speed (measured 7.3px/ms coming home from Tokens), which read
       as a lurch in the middle of a calm flight */
    const e = (1 - Math.cos(Math.PI * q)) / 2;
    cam = { x: from.x + (target.x - from.x) * e,
            y: from.y + (target.y - from.y) * e,
            k: (from.k + (target.k - from.k) * e) * (1 - dip * Math.sin(Math.PI * q)) };
    if (q >= 1) { cam = { ...target }; camAnim = null; }
    applyCam();
    if (q < 1) camAnim = requestAnimationFrame(tick);
  };
  camAnim = requestAnimationFrame(tick);
}
/* Frame a world point at a chosen screen position and scale. */
function framePoint(wx, wy, k, sx = .5, sy = .42) {
  const c = $("#canvas");
  return { x: c.clientWidth * sx - wx * k, y: c.clientHeight * sy - wy * k, k };
}
function fitCam() {
  /* Fit must fit: Detail runs past the frame by design, so the camera
     scales to the laid-out content instead of only returning home.
     In a territory, Fit reframes that territory. */
  const c = $("#canvas"), H = c.clientHeight, W = c.clientWidth;
  if (state.mode !== "investigate") { flyTo(territoryCam(state.mode), 640); return; }
  const k = worldBottom > H - 57 ? Math.max(.5, (H - 58) / worldBottom) : 1;
  flyTo({ x: k < 1 ? (W - W * k) / 2 : 0, y: 0, k }, 600);
}
function territoryCam(m) {
  const c = $("#canvas"), H = c.clientHeight, W = c.clientWidth;
  const host = $(m === "trace" ? "#traceWorld" : "#diffWorld");
  const contentH = host?.querySelector(".view")?.offsetHeight || H;
  /* full size when it already fits; the 20px breathing room is only
     for a territory that must shrink to fit at all */
  const k = contentH <= H ? 1 : (H - 20) / Math.max(contentH, 1);
  return { x: (W - W * k) / 2, y: -(m === "trace" ? TRACE_Y : DIFF_Y) * k, k };
}
function modeCam(m) {
  /* Both territories arrive fitted: Trace at full size only fits a
     tall frame (it ran 100px past a 1440x900 canvas), and Tokens'
     inspect row must never hide below the fold waiting for Fit. */
  return m === "trace" || m === "diff" ? territoryCam(m) : { x: 0, y: 0, k: 1 };
}
function zoomCam(f, cx, cy) {
  const c = $("#canvas"), r = c.getBoundingClientRect();
  const px = cx ?? r.width / 2, py = cy ?? r.height / 2;
  const k = Math.max(.6, Math.min(1.9, cam.k * f));
  flyTo({ x: px - (px - cam.x) * k / cam.k, y: py - (py - cam.y) * k / cam.k, k },
        cx == null ? 420 : 180);
}
let drag = null, draggedAt = 0;
document.addEventListener("pointerdown", (e) => {
  const c = $("#canvas");
  if (state.focus || presentStage != null || !c.contains(e.target) || !$("#world")
    || e.target.closest("button,input,.card,.cam,.replay,details,summary")) return;
  if (camAnim) { cancelAnimationFrame(camAnim); camAnim = null; }
  drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false };
});
document.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  drag.moved = true; document.body.classList.add("panning");
  cam.x = drag.cx + dx; cam.y = drag.cy + dy; applyCam();
});
document.addEventListener("pointerup", () => {
  if (drag?.moved) draggedAt = Date.now();
  drag = null; document.body.classList.remove("panning");
});
document.addEventListener("click", (e) => {
  if (Date.now() - draggedAt < 250 && $("#canvas").contains(e.target)) {
    e.stopPropagation(); e.preventDefault(); draggedAt = 0; }
}, true);
document.addEventListener("wheel", (e) => {
  const c = $("#canvas");
  if (state.focus || presentStage != null || !c.contains(e.target) || !$("#world")) return;
  e.preventDefault();
  const r = c.getBoundingClientRect();
  zoomCam(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
}, { passive: false });

/* ---------- presentation: six stages, demonstration order ----------
   A logical walk through recorded evidence, explicitly not a
   timeline. Every number below is read from the recorded data;
   the trace stages name the shared pair and the one demo run. */
let presentStage = null;
function presentStages() {
  const r = recordedRun(state.runId === "live" ? "demo" : state.runId);
  const d = depByName(r, "Werkzeug") || r.deps.find((x) => x.osv === "found") || r.deps[0];
  const p = D.original_pair, demo = D.demo_run;
  const osvCalls = r.deps.flatMap((x) => x.advisory), lookups = r.deps.flatMap((x) => x.lookup);
  const gaps = r.deps.filter((x) => x.osv === "not_checked");
  const bad = r.warnings.filter((w) => w.code === "unsupported_claim");
  const wire = (items) => `<div class="pr-wire">${items.map(([k, v, sub, cls]) =>
    `<div class="pr-node ${cls || ""}"><span class="pr-dot"></span><span class="pr-k">${k}</span>
     <b>${v}</b><small>${sub}</small></div>`).join("")}</div>`;
  return [
    { t: "Manifest", h: "Eight pins. One locked file.",
      p: `The task was frozen at commit ${esc(D.task.locked_commit.slice(0, 12))}… — ${esc(r.repo)} / ${esc(r.manifestPath)}. Everything after this is about these exact lines.`,
      body: `<div class="pr-manifest">${D.manifest_recorded.lines.map((l, i) =>
        `<div class="${i + 1 === d.line ? "me" : ""}"><span>${i + 1}</span>${esc(l)}</div>`).join("")}</div>` },
    { t: "Tool Execution", h: "The agent asked. Mostly.",
      p: `${r.fetchCall ? "1 manifest fetch" : "No fetch recorded"}, ${lookups.length} registry lookups, ${osvCalls.length} OSV checks — recorded calls with recorded durations. Span positions were not saved, so this is logical order.`,
      body: wire([["FETCH", "1 call", r.fetchCall ? esc(r.fetchCall.duration) : "not recorded"],
        ["REGISTRY", lookups.length + " lookups", "every package asked"],
        ["OSV", osvCalls.length + " checks", gaps.length + " packages never asked", "gap"],
        ["PLAN", r.warnings.length + " warnings", "deterministic plan check", "claim"]]) },
    { t: "Security Evidence", h: `${esc(d.name)} carries ${d.count ?? "recorded"} advisories.`,
      p: `${r.deps.filter((x) => x.osv === "found").map((x) => esc(x.name) + " " + x.count).join(" · ")} — and ${gaps.length} packages with no OSV answer at all. Unknown is not safe, and no severity is in the data.`,
      body: `<div class="pr-big"><b>${d.count ?? "?"}</b><span>advisories against ${esc(d.name)} ${esc(d.declaredBare)}<br><small>${esc(d.idSource)}</small></span></div>
        <div class="pr-ids">${d.ids.slice(0, 6).map(esc).join("<br>")}${d.ids.length > 6 ? `<br><span>+ ${d.ids.length - 6} more</span>` : ""}</div>` },
    { t: "Model Claim", h: "Then the model wrote the plan.",
      p: `The upgrade row is a claim, not a tool result. No test suite was run${bad.length ? ", and the plan check caught wording no tool supports" : ""}.`,
      body: `<div class="pr-quote">“${esc((d.row?.[4] || d.row?.[3] || "No row for this case.").slice(0, 220))}”<small>${esc(d.name)} · ${esc(d.declared)} → ${esc(d.row?.[2] || d.latest || "—")} · the model's row</small></div>
        ${bad.map((w) => `<div class="warn"><span class="code">unsupported_claim</span><p>${esc(w.detail)}</p></div>`).join("")}` },
    { t: "Trace Anomaly", h: "One trace held two runs.",
      p: "The dashboard said 5.15 minutes. Almost all of it was idle time between two short roots sharing one trace id. That is not latency.",
      body: `<div class="pr-trace"><span class="pr-id rust-t">${esc(p.shared_trace_id)}</span>
        <div class="pr-axis"><i class="root-a"></i><em>idle 296.7s</em><i class="root-b"></i></div>
        <div class="pr-caps"><span>v1 root · 7.641021013s</span><span>v2 root · 4700.310946ms</span></div></div>` },
    { t: "Verified Fix", h: "After the fix: its own trace.",
      p: "One recorded demo run landed in a separate trace with a run id that matches the response exactly. One run proves that run — the original pair stays shared in history.",
      body: `<div class="pr-trace"><span class="pr-id">${esc(demo.sentry.trace_id)}</span>
        <div class="pr-axis"><i class="root-full"></i></div>
        <div class="pr-caps"><span>one root · 4801.285982ms · 33 spans · 0 issues</span><span class="match">run id exact ✓</span></div>
        <div class="pr-runid">response ${esc(demo.response.run_id)}<br>trace&nbsp;&nbsp;&nbsp;${esc(demo.sentry.app_run_id)}</div></div>` },
  ];
}
/* Presentation is not a slideshow and has no stage of its own: the
   caption rides over the live canvas while the camera walks the real
   objects -- the manifest sockets, the recorded calls, Werkzeug's
   own wire, its model claim, then down the same world to the shared
   trace and the verified one. The state the user left is restored
   exactly on exit. */
let presentSaved = null;
function goPresent(i, instant = false) {
  /* instant is the resize path only: same stage, new frame. The
     camera is placed, not flown (measured before: 148px of drift
     and a caption fading back from zero after a mid-stage resize),
     and the caption that is already on screen stays on screen. */
  presentStage = Math.max(0, Math.min(5, i));
  const c = $("#canvas"), W = c.clientWidth, H = c.clientHeight, r = run();
  const hero = depByName(r, "Werkzeug") || r.deps.find((x) => x.osv === "found") || r.deps[0];
  stopReplay(false);
  state.zoom = "evidence";
  if (presentStage <= 1) {
    state.mode = "investigate"; state.focus = null; state.gapOpen = false;
    state.replay = presentStage === 0 ? 0 : 2;
    layout(); renderDossier();
    { const k = .86; flyTo({ x: (W - W * k) / 2, y: 54, k }, instant ? 0 : 560); }
  } else if (presentStage <= 3) {
    state.mode = "investigate"; state.replay = null; state.focus = hero.name;
    state.step = presentStage === 2 ? 2 : 3;
    layout(); renderDossier();
    { const k = .94; flyTo({ x: (W - W * k) / 2, y: 50, k }, instant ? 0 : 560); }
  } else {
    state.mode = "trace"; state.focus = null; state.replay = null;
    state.traceSel = presentStage === 4 ? "v1" : "demo";
    layout(); renderDossier(); renderTraceTerritory();
    const el = $("#traceDemo");
    /* frame between the top strip and the caption, measured: at a
       fixed .92 the anomaly stage ran its closing note under the
       caption, and the fix stage sat high with dead room below */
    const contentH = $("#traceWorld .view")?.offsetHeight || H;
    /* the caption is measured, not assumed: a fixed 225px reserve
       broke the moment the caption kept one honest height */
    const avail = H - 66 - ($(".pr-caption")?.offsetHeight || 188);
    const k = presentStage === 4 ? Math.min(.92, avail / contentH) : .92;
    const demoH = (el ? el.offsetHeight : 400) * k;
    flyTo({ x: (W - W * k) / 2,
      y: presentStage === 4 ? 62 - TRACE_Y * k
        : Math.max(80, 60 + (avail - demoH) / 2)
          - (TRACE_Y + (el ? el.offsetTop : 420)) * k, k }, instant ? 0 : 860);
  }
  if (!instant || !$(".pr-caption")) renderPresent();
}
function renderPresent() {
  let box = $("#presenter");
  if (!box) { box = document.createElement("div"); box.id = "presenter"; document.body.appendChild(box); }
  if (presentStage == null) { box.className = ""; box.innerHTML = ""; return; }
  const stages = presentStages(), st = stages[presentStage];
  box.className = "on";
  box.innerHTML = `<div class="pr-top"><span class="pr-brand">PatchTrace · recorded evidence · the same canvas</span>
      <span class="pr-order">demonstration order — not a timeline</span></div>
    <div class="pr-caption">
      <div class="pr-no">0${presentStage + 1} <span>/ 06 · ${st.t.toUpperCase()}</span></div>
      <div class="pr-text"><h1>${st.h}</h1><p>${st.p}</p></div>
      <div class="pr-nav"><button class="btn" id="prPrev" ${presentStage === 0 ? "disabled" : ""}>←</button>
        <div class="pr-steps">${stages.map((x, i) =>
          `<button data-pr="${i}" class="${i === presentStage ? "on" : i < presentStage ? "done" : ""}" aria-label="${x.t}"><i></i>${x.t}</button>`).join("")}</div>
        <button class="btn primary" id="prNext">${presentStage === 5 ? "Finish" : "Next →"}</button></div>
    </div>`;
  $("#prPrev").onclick = () => goPresent(presentStage - 1);
  $("#prNext").onclick = () => presentStage === 5 ? togglePresent() : goPresent(presentStage + 1);
  box.querySelectorAll("[data-pr]").forEach((b) => b.onclick = () => goPresent(+b.dataset.pr));
}

/* ---------- modes, keys, boot ---------- */
function setMode(m) {
  stopReplay(false);
  if (m !== "investigate") { state.focus = null;
    if (state.runId === "live") { state.runId = "demo"; canvasKey = null; } }
  state.mode = m;
  renderChrome(); layout(); renderDossier();
  /* a flight down the same world, not a page -- priced by distance:
     a fixed 950ms made Trace crawl and the long trip home lurch.
     The cases stay visible (anchor full, context ghosted) until the
     territory itself is in frame, so the gap between territories is
     never an empty screen. */
  const target = modeCam(m);
  const dist = Math.hypot(target.x - cam.x, target.y - cam.y);
  flyTo(target, Math.round(Math.max(500, Math.min(940, 460 + dist * 0.32))));
}
function setRun(id) {
  state.runId = id; state.focus = null; state.query = "all"; state.search = "";
  state.mode = "investigate"; state.gapOpen = false; stopReplay(false); canvasKey = null;
  renderChrome(); layout(); renderDossier();
  flyTo({ x: 0, y: 0, k: 1 }, 500);
  if (id === "live") loadLiveStatus();
}
function togglePresent() {
  const on = !document.body.classList.contains("present");
  if (on) {
    presentSaved = { mode: state.mode, focus: state.focus, step: state.step,
      replay: state.replay, gapOpen: state.gapOpen, zoom: state.zoom,
      traceSel: state.traceSel, cam: { ...cam }, vp: [innerWidth, innerHeight] };
    document.body.classList.add("present");
    /* The six-stage walk is recorded evidence; a live run keeps the
       plain chrome-less canvas rather than borrowing recorded stages. */
    if (state.runId === "live") { presentStage = null; layout(true); return; }
    goPresent(0);
    return;
  }
  document.body.classList.remove("present");
  presentStage = null; renderPresent();
  if (presentSaved && state.runId !== "live") {
    Object.assign(state, { mode: presentSaved.mode, focus: presentSaved.focus,
      step: presentSaved.step, replay: presentSaved.replay,
      gapOpen: presentSaved.gapOpen, zoom: presentSaved.zoom, traceSel: presentSaved.traceSel });
    renderChrome(); layout(); renderDossier(); renderTraceTerritory();
    /* a camera saved at another window size points at territories
       that have since moved; reframe those, keep a panned overview */
    const resized = presentSaved.vp
      && (presentSaved.vp[0] !== innerWidth || presentSaved.vp[1] !== innerHeight);
    flyTo(resized && state.mode !== "investigate" ? modeCam(state.mode)
      : presentSaved.cam, 1000);
  } else layout(true);
  presentSaved = null;
}
document.addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName || "");
  if (e.key === "Escape") {
    if (!$("#liveSheet").hidden) { $("#liveSheet").hidden = true; return; }
    if (document.body.classList.contains("present")) { togglePresent(); return; }
    if (typing) { document.activeElement.blur(); return; }
    if (state.replay != null) stopReplay();
    else if (state.focus) focusCase(null);
    else if (state.mode !== "investigate") setMode("investigate");
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (presentStage != null && (e.key === "ArrowRight" || e.key === " ")) {
    e.preventDefault(); if (presentStage === 5) togglePresent(); else goPresent(presentStage + 1); return; }
  if (presentStage != null && e.key === "ArrowLeft") {
    goPresent(presentStage - 1); return; }
  if (presentStage != null) { if (e.key === "p" || e.key === "P") togglePresent(); return; }
  if (e.key === "/") { e.preventDefault();
    if (!state.toolsOpen) { state.toolsOpen = true; renderChrome(); layout(true); }
    $("#search")?.focus(); }
  else if (e.key === "p" || e.key === "P") togglePresent();
  else if (e.key === "ArrowRight" && state.focus) setStep(state.step + 1);
  else if (e.key === "ArrowLeft" && state.focus) setStep(state.step - 1);
  else if (e.key === "1") setMode("investigate");
  else if (e.key === "2") setMode("trace");
  else if (e.key === "3") setMode("diff");
});
/* Resize is a new frame, not a journey: the old 90ms debounce left
   the previous size's rows on screen, then animated them for .65s
   (measured 157px of drift in the first resized frame). Place the
   new layout synchronously, transitions off, camera re-framed. */
addEventListener("resize", () => {
  $("#canvas").classList.add("placing");
  layout(true);
  if (presentStage != null) {
    $("#canvas").classList.add("placing");   /* layout() flushed the first one */
    goPresent(presentStage, true);
  } else if (state.mode !== "investigate") flyTo(modeCam(state.mode), 0);
});

renderChrome(); layout(); loadLiveStatus();
window.__forensics = { state, run, focusCase, setMode, setRun, setStep, evidenceSteps, verdict, flyTo, goPresent, strandY,
  weightOf, caseGroups, presentStages, get cam() { return cam; }, get presentStage() { return presentStage; } };

/* ---------- adaptive mobile / tablet (<=1279px) ----------
   The same backend, data, state and evidence functions as the desktop
   studio; only the layout and interaction differ. Desktop above the
   breakpoint is untouched: this layer renders nothing there, and its
   CSS lives inside one media query. Mobile is built for a thumb, not
   shrunk: a vertical evidence rail, one case at a time, bottom
   sheets for depth, and the graph only when asked for, fullscreen.
   Honesty rules are inherited, not restated in new numbers: every
   value below comes from run(), evidenceSteps(), verdict() or the
   recorded data the desktop reads. */
(function () {
  const mq = matchMedia("(max-width:1279px)");
  const root = document.createElement("div");
  root.id = "mobileApp";
  document.body.appendChild(root);
  let sheet = null;          /* tools | details | null */
  let presenting = null;     /* mobile stage index or null */
  let graphOpen = false;
  let g = { x: 12, y: 8, k: 1 };
  const M = (s, r = root) => r.querySelector(s);
  const MA = (s, r = root) => [...r.querySelectorAll(s)];

  const stState = (d, id) => {
    if (id === "manifest") return "verified";
    if (id === "registry") { const c = pickCall(d.lookup);
      return c && c.status !== "error" ? "verified" : "unchecked"; }
    if (id === "advisories") { const c = pickCall(d.advisory);
      return !c || c.status === "error" ? "unchecked" : d.osv === "found" ? "found" : "verified"; }
    return d.warnings.some((w) => w.code === "unsupported_claim") ? "unsupported" : "claim";
  };
  const ST_SHORT = { manifest: "MANIFEST", registry: "REGISTRY", advisories: "ADVISORIES", plan: "PLAN" };
  function wire(d, labels = true) {
    return `<span class="m-wire" aria-hidden="true">${STATIONS.map((st, i) => {
      const s = stState(d, st.id);
      const dim = state.replay != null && i > state.replay ? " dim" : "";
      const seg = i ? `<i class="m-seg ${s === "unchecked" || stState(d, STATIONS[i - 1].id) === "unchecked" && st.id === "plan" ? "gap" : s}"></i>` : "";
      return seg + `<span class="m-sock ${s}${dim}"><b></b>${labels ? `<small>${ST_SHORT[st.id]}</small>` : ""}</span>`;
    }).join("")}</span>`;
  }
  const statusLine = (d) => d.osv === "found" ? `${d.count ?? "?"} advisories found`
    : d.osv === "none" ? "none found in OSV" : "not checked — unknown, not safe";

  function caseRow(r, d) {
    const detail = state.zoom === "detail";
    const look = pickCall(d.lookup), osv = pickCall(d.advisory);
    return `<button type="button" class="m-case w-${weightOf(d)}" data-case="${esc(d.name)}"
      aria-label="Investigate ${esc(d.name)}: ${esc(statusLine(d))}">
      <span class="m-case-top"><span class="m-no">${String(r.deps.indexOf(d) + 1).padStart(2, "0")}</span>
        <span class="m-name">${esc(d.name)}</span>${flagOf(d)}<span class="m-chev">›</span></span>
      <span class="m-case-meta"><span class="mono">${esc(d.declared)}${d.latest ? " → " + esc(d.latest) : ""}</span>
        <span>${esc(statusLine(d))}${d.warnings.length ? ` · ${d.warnings.length} warning${d.warnings.length > 1 ? "s" : ""}` : ""}</span></span>
      ${state.zoom === "map" ? "" : wire(d)}
      ${detail ? `<span class="m-case-facts mono">${look ? "lookup " + esc(look.duration) : "no lookup"} · ${osv ? "OSV " + esc(osv.duration) : "no OSV call"} · ${d.row ? "model row present" : "no model row"}</span>` : ""}
    </button>`;
  }

  function overview(r) {
    const found = r.deps.filter((d) => d.osv === "found").length;
    const unchecked = r.deps.filter((d) => d.osv === "not_checked").length;
    const groups = caseGroups(r).map((gr) => ({ ...gr, deps: gr.deps.filter((d) => queryMatch(r, d)) }))
      .filter((gr) => gr.deps.length);
    const shown = groups.reduce((n, gr) => n + gr.deps.length, 0);
    const replay = state.replay == null ? "" : (() => {
      const st = STATIONS[state.replay];
      const s = r.steps.find((x) => x.step === st.stepOf(r));
      return `<section class="m-replay" aria-label="Replay">
        <div><span class="m-k">REPLAY · LOGICAL ORDER, NOT A TIMELINE</span>
        <b>${s ? "Step " + s.step + " · " : ""}${esc(s?.name || st.label)}</b>
        <small>${st.label}${s ? " · " + esc(s.duration) : ""}</small></div>
        <div class="m-replay-btns">
          <button type="button" data-m="rprev" ${state.replay === 0 ? "disabled" : ""} aria-label="Previous step">←</button>
          <span class="mono">${state.replay + 1}/4</span>
          <button type="button" data-m="rnext" ${state.replay === 3 ? "disabled" : ""} aria-label="Next step">→</button>
          <button type="button" data-m="rexit">Exit</button></div></section>`;
    })();
    return `<section class="m-hero">
        <span class="m-k">${r.recorded ? "RECORDED · NOT A NEW RUN" : "LIVE RUN"} · ${esc(r.name.toUpperCase())} · ${esc(r.when.toUpperCase())}</span>
        <h1>${r.deps.length} dependencies.</h1>
        <p><b>${found} with advisories.</b> ${unchecked} ${r.recorded ? "were never checked" : "unchecked"} — unknown, not safe.</p>
        <p class="m-src mono">${esc(r.repo)}<br>${esc(r.manifestPath)} · ${esc(r.model)} · ${esc(r.harness)}</p>
        <div class="m-hero-actions">
          <button type="button" class="m-btn" data-m="graph">Explore the graph</button>
          <button type="button" class="m-btn quiet" data-m="tools">Runs &amp; filters</button>
        </div>
      </section>${replay}
      ${state.query !== "all" || state.search ? `<p class="m-filter">Showing ${shown} of ${r.deps.length} cases${state.search ? ` matching “${esc(state.search)}”` : ""}.
        <button type="button" data-m="clearfilter">Clear</button></p>` : ""}
      ${groups.length ? groups.map((gr) => `<section class="m-group">
          <header><h2>${gr.label}</h2><span>${esc(gr.why)}</span><b class="mono">${gr.deps.length}</b></header>
          <div class="m-cases">${gr.deps.map((d) => caseRow(r, d)).join("")}</div></section>`).join("")
        : `<p class="m-empty-note">No case matches. Nothing was hidden by the data — only by the filter.</p>`}
      <p class="m-foot">Stations are logical order, not time. Span positions were not saved. Latest is not safe.</p>`;
  }

  function investigation(r, d) {
    const steps = evidenceSteps(r, d);
    const idx = r.deps.indexOf(d);
    const prev = r.deps[idx - 1], next = r.deps[idx + 1];
    return `<section class="m-inv-head">
        <button type="button" class="m-back" data-m="back">← Cases</button>
        <span class="m-k">INVESTIGATION · CASE ${idx + 1} OF ${r.deps.length} · ${r.recorded ? "RECORDED" : "LIVE"}</span>
        <h1>${esc(d.name)} ${flagOf(d)}</h1>
        <p>${esc(verdict(r, d))}</p>
      </section>
      <ol class="m-lineage">${steps.map((s, i) => {
        const open = state.step === i;
        return `<li class="m-station ev-${s.ev}${open ? " open" : ""}">
          <span class="m-rail" aria-hidden="true"><b></b></span>
          <div class="m-station-body">
            <button type="button" class="m-station-head" data-step="${i}" aria-expanded="${open}">
              <span class="m-station-k"><small>0${i + 1}</small> ${s.k}</span>
              <span class="m-station-big">${s.big}</span>
              <span class="m-chev">${open ? "−" : "+"}</span></button>
            ${open ? `<div class="m-station-detail">
                ${state.lens ? evTag(s.ev) : ""}
                <p>${s.p}</p>
                <div class="m-fact mono">${s.fact}</div>
                <div class="m-extra">${cardExtra(r, d, s.id)}</div>
              </div>` : `<div class="m-station-compact">${state.lens ? evTag(s.ev) : ""}</div>`}
          </div></li>`;
      }).join("")}</ol>
      <div class="m-inv-actions">
        <button type="button" class="m-btn" data-m="details">Evidence details</button>
        ${r.recorded ? `<button type="button" class="m-btn quiet" data-m="totrace">Trace forensics</button>` : ""}
      </div>
      <nav class="m-case-nav" aria-label="Other cases">
        ${prev ? `<button type="button" data-case="${esc(prev.name)}"><small>← PREVIOUS</small><b>${esc(prev.name)}</b></button>` : "<span></span>"}
        ${next ? `<button type="button" class="r" data-case="${esc(next.name)}"><small>NEXT →</small><b>${esc(next.name)}</b></button>` : "<span></span>"}
      </nav>`;
  }

  function traceMobile() {
    const p = D.original_pair, demo = D.demo_run;
    const t0 = Date.parse(p.v1.sentry.root_start_utc);
    const v1End = t0 + p.v1.sentry.root_duration_s * 1000;
    const v2Start = Date.parse(p.v2.sentry.root_start_utc);
    const t1 = Date.parse(p.v2.sentry.root_end_utc);
    const x = (t) => ((t - t0) / (t1 - t0) * 100).toFixed(2) + "%";
    const w = (a, b) => Math.max(1.2, (b - a) / (t1 - t0) * 100).toFixed(2) + "%";
    const idle = ((v2Start - v1End) / 1000).toFixed(1);
    const roots = {
      v1: { t: "v1 root", d: "7.641021013s", cls: "found", rows: [["ROOT START", p.v1.sentry.root_start_utc],
        ["ROOT DURATION", "7.641021013s"], ["RUN ID IN SPAN", "no — not recorded there"], ["TOOL SHAPE", "sequential"]] },
      v2: { t: "v2 root", d: "4700.310946ms", cls: "verified", rows: [["ROOT START", p.v2.sentry.root_start_utc],
        ["ROOT DURATION", "4700.310946ms"], ["ROOT SPAN", p.v2.sentry.root_span_id], ["LOOKUPS", p.v2.sentry.lookup_shape]] },
      demo: { t: "Demo root, after the fix", d: "4801.285982ms", cls: "verified", rows: [["ROOT", demo.sentry.root_start_utc],
        ["DURATION", "4801.285982ms"], ["SPANS / ISSUES", demo.sentry.span_count + " / " + demo.sentry.issues],
        ["APP RUN ID", demo.sentry.app_run_id], ["RESPONSE RUN ID", demo.response.run_id],
        ["MATCH", demo.response.run_id === demo.sentry.app_run_id ? "exact ✓" : "no"],
        ["OVERLAP, AS SAVED", "8 lookups · 3 advisory checks"]] },
    };
    const rootRow = (id) => { const a = roots[id], open = state.traceSel === id;
      return `<li class="m-station ev-${a.cls === "found" ? "unsupported" : "verified"}${open ? " open" : ""}">
        <span class="m-rail" aria-hidden="true"><b></b></span><div class="m-station-body">
        <button type="button" class="m-station-head" data-trace="${id}" aria-expanded="${open}">
          <span class="m-station-k">${a.t.toUpperCase()}</span>
          <span class="m-station-big mono-sm">${a.d}</span><span class="m-chev">${open ? "−" : "+"}</span></button>
        ${open ? `<div class="m-station-detail">${a.rows.map(([k, v]) =>
          `<div class="m-kv"><span>${k}</span><b>${esc(v)}</b></div>`).join("")}</div>` : ""}
        </div></li>`; };
    return `<section class="m-hero">
        <span class="m-k">DEEP ENGINEERING · TRACE · RECORDED</span>
        <h1>One trace held two runs.</h1>
        <p>The dashboard said 5.15 minutes. Almost all of it was nobody running anything:
        two short roots, minutes apart, sharing one trace id. This axis is real clock time,
        because root starts and durations were saved. Individual span positions were not,
        so no span is placed here.</p>
      </section>
      <section class="m-trace-box">
        <span class="flag found">SHARED TRACE</span>
        <b class="m-id mono">${esc(p.shared_trace_id)}</b>
        <small>1 trace row · 2 agent runs · 66 spans for both · 5.15min is not latency</small>
        <div class="m-axis" role="img" aria-label="Real clock axis: a short v1 root, ${idle} seconds idle, then a short v2 root">
          <i class="m-idle" style="left:${x(v1End)};width:${w(v1End, v2Start)}"></i>
          <i class="m-root rust" style="left:${x(t0)};width:${w(t0, v1End)}"></i>
          <i class="m-root steel" style="left:${x(v2Start)};width:${w(v2Start, t1)}"></i>
        </div>
        <div class="m-axis-caps mono"><span>15:40:31.069Z</span><b>${idle}s idle</b><span>15:45:40.090Z</span></div>
        <p class="m-note">${esc(p.shared_trace_note)} The shared row does not.</p>
      </section>
      <ol class="m-lineage">${rootRow("v1")}${rootRow("v2")}</ol>
      <section class="m-trace-box">
        <span class="flag none">AFTER THE TRACE-BOUNDARY FIX</span>
        <b class="m-id mono">${esc(demo.sentry.trace_id)}</b>
        <small>recorded demo, 14 Dec 2026 WIB · its own trace · span positions inside were not saved, so none are drawn</small>
        <div class="m-axis" role="img" aria-label="One demo root, 4801.285982 milliseconds">
          <i class="m-root steel" style="left:0;width:100%"></i></div>
        <div class="m-axis-caps mono"><span>${esc(demo.sentry.root_start_utc)}</span></div>
      </section>
      <ol class="m-lineage">${rootRow("demo")}</ol>
      <p class="m-foot">What this proves: the demo run landed in its own trace with a matching run id.
      It is one recorded run after the fix, not a proof about every future run, and the original pair stays shared in history.</p>`;
  }

  function tokensMobile() {
    const a = recordedRun("v1"), b = recordedRun("v2"), p = D.original_pair;
    const max = Math.max(...a.steps.map((s) => s.usage.prompt_token_count),
      ...b.steps.map((s) => s.usage.prompt_token_count));
    const i = state.diffStep - 1, sa = a.steps[i], sb = b.steps[i];
    const bar = (label, s, cls) => `<div class="m-tok ${cls}"><span>${label}</span>
      <i><b style="width:${Math.max(1.5, s.usage.prompt_token_count / max * 100).toFixed(1)}%"></b></i>
      <em class="mono">${fmt(s.usage.prompt_token_count)}</em></div>`;
    return `<section class="m-hero">
        <span class="m-k">DEEP ENGINEERING · TOKENS · ONE PAIR · RECORDED</span>
        <h1>The context is the story.</h1>
        <p>Same locked task, same tools, one run per harness. v1 carries most of each registry
        response back to the model; v2 trims tool results to the fields the plan needs.
        Bar length is recorded prompt tokens — watch step 3.</p>
      </section>
      <section class="m-tok-steps">${a.steps.map((s, j) => `
        <button type="button" class="m-tok-step${state.diffStep === s.step ? " sel" : ""}" data-dstep="${s.step}"
          aria-pressed="${state.diffStep === s.step}">
          <span class="m-tok-head"><small>STEP ${s.step}</small><b>${esc(s.name)}</b></span>
          ${bar("v1", s, "v1")}${bar("v2", b.steps[j], "v2")}
          <small class="m-tok-out mono">out +${fmt(s.usage.candidates_token_count)} / +${fmt(b.steps[j].usage.candidates_token_count)}</small>
        </button>`).join("")}
      </section>
      <section class="m-panel"><h2>STEP ${sa.step} · ${esc(sa.name).toUpperCase()}</h2>
        <div class="m-kv"><span>V1</span><b>${esc(sa.duration)} · ${fmt(sa.usage.prompt_token_count)} + ${fmt(sa.usage.candidates_token_count)} tok</b></div>
        <div class="m-kv"><span>V2</span><b>${esc(sb.duration)} · ${fmt(sb.usage.prompt_token_count)} + ${fmt(sb.usage.candidates_token_count)} tok</b></div>
        <div class="m-kv"><span>PROMPT DIFFERENCE</span><b>${sa.usage.prompt_token_count === sb.usage.prompt_token_count ? "identical" : fmt(Math.abs(sa.usage.prompt_token_count - sb.usage.prompt_token_count)) + " fewer in v2"}</b></div>
        <p class="m-note">${state.diffStep === 1 ? "Same tokens, different model latency. The model varies on its own."
          : state.diffStep === 4 ? "v1 had 9,783 cached input tokens here." : "One run each. v1 always ran first."}</p>
      </section>
      <section class="m-panel"><h2>THIS PAIR ONLY</h2>
        ${[["Root v1 → v2", "7.641021013s → 4700.310946ms"], ["Shorter", "2.940710067s · 38.5% of v1"],
           ["Total tokens", "28,277 → 8,029"], ["Fewer", "20,248 · 71.6% of v1"],
           ["Tool calls", "12 → 12 · 0 failures both"], ["Displayed span cost sum", "$0.008031 → $0.004534"]]
          .map(([k, v]) => `<div class="m-kv"><span>${k}</span><b>${v}</b></div>`).join("")}
        <p class="m-note">Sum of displayed span costs, not a trace total and not a bill.</p>
      </section>
      <section class="m-panel"><h2>TOOL SHAPE</h2>
        <p>v1 ran calls one after another. In v2 the 8 lookups ran on 4 threads in 2 waves
        inside a saved window, and the 3 advisory checks overlapped.</p>
        <div class="m-kv"><span>v2 lookup window</span><b>15:45:36.872Z → .960Z</b></div>
        <div class="m-kv"><span>v2 advisory window</span><b>15:45:37.755Z → 38.179Z</b></div>
        <p class="m-note">Whole tool wall time for either run was not saved.</p>
      </section>
      <section class="m-panel"><h2>WHY THIS IS NOT A BENCHMARK</h2>
        ${p.differences_this_pair_only.confounds.map((c) => `<p class="m-confound">${esc(c)}</p>`).join("")}
      </section>`;
  }

  function liveEmpty() {
    return `<section class="m-hero m-live-empty">
      <span class="m-k sage">LIVE SERVER · SEPARATE FROM RECORDED</span>
      <h1>No live run yet.</h1>
      <p>This is the live server, kept apart from the recorded runs. Nothing is drawn
      until a real response answers, and recorded data is never shown here.</p>
      <p class="m-src mono">${esc(liveStatusText())}</p>
      <div class="m-hero-actions"><button type="button" class="m-btn primary" data-m="live">New live run…</button>
      <button type="button" class="m-btn quiet" data-m="recorded">Back to recorded</button></div>
    </section>`;
  }

  function mainHtml() {
    const r = run();
    if (state.mode === "trace") return traceMobile();
    if (state.mode === "diff") return tokensMobile();
    if (!r) return liveEmpty();
    const d = depByName(r, state.focus);
    return d ? investigation(r, d) : overview(r);
  }

  function toolsSheet() {
    const r = run();
    const seg = (label, items, cur, attr) => `<div class="m-field"><span>${label}</span>
      <div class="m-pills">${items.map(([v, t]) =>
        `<button type="button" data-${attr}="${v}" aria-pressed="${cur === v}">${t}</button>`).join("")}</div></div>`;
    return `<h2>Runs &amp; tools</h2>
      ${seg("RUN", [["demo", "Demo v2"], ["v1", "Pair v1"], ["v2", "Pair v2"], ["live", "Live"]], state.runId, "run")}
      ${r && state.mode === "investigate" ? `
      ${seg("QUERY", [["all", `All ${r.deps.length}`], ["found", `Advisories ${r.deps.filter((d) => d.osv === "found").length}`],
        ["unchecked", `${r.recorded ? "Never checked" : "Unchecked"} ${r.deps.filter((d) => d.osv === "not_checked").length}`],
        ["flagged", `Flagged ${r.deps.filter((d) => d.warnings.length).length}`]], state.query, "query")}
      <div class="m-field"><span>FIND A CASE</span>
        <input id="mSearch" type="search" placeholder="Dependency name" value="${esc(state.search)}" aria-label="Find a dependency"></div>
      ${seg("DENSITY", [["map", "Map"], ["evidence", "Evidence"], ["detail", "Detail"]], state.zoom, "zoom")}` : ""}
      <div class="m-sheet-actions">
        <button type="button" class="m-btn quiet" data-m="lens" aria-pressed="${state.lens}">Evidence lens ${state.lens ? "on" : "off"}</button>
        <button type="button" class="m-btn quiet" data-m="motion" aria-pressed="${state.motionOff}">${state.motionOff ? "Motion off" : "Motion calm"}</button>
        ${r && state.mode === "investigate" ? `<button type="button" class="m-btn quiet" data-m="replay">▶ Replay logical order</button>
        <button type="button" class="m-btn quiet" data-m="graph">Explore the graph</button>` : ""}
        ${state.runId !== "live" ? `<button type="button" class="m-btn quiet" data-m="present">Present recorded evidence</button>` : ""}
        <button type="button" class="m-btn primary" data-m="live">New live run…</button>
      </div>
      <p class="m-note">Recorded and live stay apart. A live run spends the server owner's
      Gemini quota when credentials are set; without them the server refuses.</p>`;
  }

  function detailsSheet() {
    const r = run(), d = depByName(r, state.focus);
    if (!r || !d) return "<h2>No case selected</h2>";
    const steps = evidenceSteps(r, d), s = steps[state.step];
    const globalW = r.warnings.filter((w) => !w.package);
    const lensP = {
      verified: steps.filter((x) => x.ev === "verified").map((x) => x.k.toLowerCase()).join(", ") || "nothing",
      claim: "the upgrade row and its wording",
      unsupported: [...d.warnings, ...globalW].filter((w) => w.code === "unsupported_claim").length
        ? `${[...d.warnings, ...globalW].filter((w) => w.code === "unsupported_claim").length} for this case or the whole plan, named below` : "none caught by the plan check",
      unchecked: steps.filter((x) => x.ev === "unchecked").map((x) => x.k.toLowerCase()).join(", ") || "no station in this case",
    };
    return `<span class="m-k">CASE DOSSIER · ${r.recorded ? "RECORDED" : "LIVE"}</span>
      <h2>${esc(d.name)}</h2><p class="m-lede">${esc(verdict(r, d))}</p>
      ${state.lens ? `<section class="m-panel"><h3>EVIDENCE LENS</h3>
        ${Object.keys(EV).map((ev) => `<div class="m-lens-row">${evTag(ev)}<p>${esc(lensP[ev])}</p></div>`).join("")}
        <p class="m-note">A deterministic plan check, not proof. No warnings would not prove the plan right.</p></section>` : ""}
      <section class="m-panel"><h3>SELECTED · ${s.k}</h3>
        <div class="m-kv"><span>State</span><b>${EV[s.ev]}</b></div>
        <div class="m-kv"><span>Declared</span><b>${esc(d.declared)}</b></div>
        <div class="m-kv"><span>Latest${r.recorded ? " at check" : ""}</span><b>${esc(d.latest || "unknown")}</b></div>
        <div class="m-kv"><span>Advisories</span><b>${d.osv === "found" ? d.count + " found" : d.osv === "none" ? "none found" : "not checked"}</b></div>
        <p class="m-note">${s.p}</p></section>
      ${d.ids.length ? `<section class="m-panel"><h3>ADVISORY IDS · ${esc(d.idSource.toUpperCase())}</h3>
        <div class="m-ids mono">${d.ids.map(esc).join("<br>")}</div>
        ${r.recorded && d.count > 10 ? `<p class="m-note">The agent tool returns at most 10; the full ${d.count} are the manual check.</p>` : ""}</section>` : ""}
      <section class="m-panel"><h3>PLAN CHECK · THIS RUN</h3>
        ${d.warnings.length ? d.warnings.map((w) => `<div class="warn"><span class="code">${esc(w.code)}</span><p>${esc(w.detail)}</p></div>`).join("")
          : `<p class="m-note">No warning names ${esc(d.name)}.</p>`}
        ${globalW.map((w) => `<div class="warn"><span class="code">${esc(w.code)} · whole plan</span><p>${esc(w.detail)}</p></div>`).join("")}
        <details><summary>The model's plan, verbatim</summary><pre class="m-plan">${esc(r.plan)}</pre></details></section>
      <section class="m-panel"><h3>TRACE</h3>
        <div class="m-kv"><span>Trace id</span><b>${esc(r.traceId || "none in this response")}</b></div>
        <div class="m-kv"><span>Run id</span><b>${esc(r.runId || "—")}</b></div>
        <div class="m-kv"><span>Root</span><b>${esc(r.rootLabel)}</b></div>
        <p class="m-note">${esc(r.note)} Span positions were not saved, so the stations stay logical.</p>
      </section>`;
  }

  function graphHtml() {
    const r = run();
    if (!r) return "";
    const xs = [300, 500, 700, 880], W = 980, H = 120 + r.deps.length * 64;
    const col = { verified: "#6d8a9c", found: "#c05f47", unchecked: "#555b64", claim: "#b9854e", unsupported: "#c05f47" };
    return `<div class="m-graph" role="dialog" aria-label="Dependency graph, logical stations">
      <header><div><span class="m-k">GRAPH · LOGICAL STATIONS, NOT TIME</span>
        <b>${r.deps.length} strands</b></div>
        <div class="m-graph-btns">
          <button type="button" data-m="gout" aria-label="Zoom out">−</button>
          <button type="button" data-m="gfit">Fit</button>
          <button type="button" data-m="gin" aria-label="Zoom in">+</button>
          <button type="button" data-m="gclose" aria-label="Close graph">✕</button></div></header>
      <div class="m-graph-view" id="mGraphView"><div class="m-graph-world" id="mGraphWorld">
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
        ${STATIONS.map((st, i) => `<line x1="${xs[i]}" y1="34" x2="${xs[i]}" y2="${H - 16}" stroke="#24262c"/>
          <text x="${xs[i]}" y="24" text-anchor="middle" class="m-g-st">${st.label}</text>`).join("")}
        ${r.deps.map((d, j) => { const y = 84 + j * 64;
          return `<g class="m-g-case" data-gcase="${esc(d.name)}" role="button" aria-label="Investigate ${esc(d.name)}">
            <rect x="0" y="${y - 28}" width="${W}" height="56" fill="transparent"/>
            <text x="8" y="${y - 2}" class="m-g-name">${esc(d.name)}</text>
            <text x="8" y="${y + 16}" class="m-g-meta">${esc(d.declared)} · ${esc(statusLine(d))}</text>
            ${STATIONS.slice(1).map((st, i) => { const s = stState(d, st.id);
              const gap = s === "unchecked" || (st.id === "plan" && stState(d, "advisories") === "unchecked");
              return `<line x1="${xs[i]}" y1="${y}" x2="${xs[i + 1]}" y2="${y}" stroke="${gap ? "#555b64" : col[s]}"
                stroke-width="2.6" ${gap ? 'stroke-dasharray="4 8"' : ""}/>`; }).join("")}
            ${STATIONS.map((st, i) => { const s = stState(d, st.id);
              return s === "unchecked"
                ? `<circle cx="${xs[i]}" cy="${y}" r="8" fill="#101114" stroke="#7c786f" stroke-dasharray="3 3"/>`
                : `<circle cx="${xs[i]}" cy="${y}" r="7" fill="#15171b" stroke="${col[s]}" stroke-width="2.4"/>
                   <circle cx="${xs[i]}" cy="${y}" r="2.6" fill="${col[s]}"/>`; }).join("")}
          </g>`; }).join("")}
      </svg></div></div>
      <p class="m-graph-hint">Drag to pan · pinch or + / − to zoom · tap a strand to investigate. Dashed means the call never happened.</p>
    </div>`;
  }

  function presentHtml() {
    const stages = presentStages(), st = stages[presenting];
    return `<div class="m-present" role="dialog" aria-label="Presentation, recorded evidence">
      <header><span class="m-k">PATCHTRACE · RECORDED · DEMONSTRATION ORDER, NOT A TIMELINE</span>
        <button type="button" data-m="pclose" aria-label="Close presentation">✕</button></header>
      <div class="m-present-body">
        <span class="m-pr-no mono">0${presenting + 1} <small>/ 06 · ${st.t.toUpperCase()}</small></span>
        <h1>${st.h}</h1><p>${st.p}</p>
        <div class="m-pr-stage">${st.body}</div>
      </div>
      <nav>
        <button type="button" class="m-btn quiet" data-m="pprev" ${presenting === 0 ? "disabled" : ""}>← Back</button>
        <span class="m-pr-dots">${stages.map((x, i) =>
          `<button type="button" data-pr="${i}" class="${i === presenting ? "on" : ""}" aria-label="${x.t}"></button>`).join("")}</span>
        <button type="button" class="m-btn primary" data-m="pnext">${presenting === 5 ? "Finish" : "Next →"}</button>
      </nav></div>`;
  }

  function renderMain(scroll = null) {
    const main = M("#mMain"); if (!main) return;
    main.innerHTML = mainHtml();
    bind(main);
    if (scroll === "top") scrollTo(0, 0);
    else if (typeof scroll === "number") scrollTo(0, scroll);
    syncChrome();
  }
  function syncChrome() {
    const r = run(), live = state.runId === "live";
    const pill = M("#mPill");
    if (pill) { pill.textContent = live ? (r ? "● LIVE" : "○ LIVE") : "● RECORDED";
      pill.classList.toggle("live", live); }
    MA("[data-nav]").forEach((b) => b.setAttribute("aria-pressed",
      String(b.dataset.nav === state.mode)));
  }
  function renderSheet() {
    const host = M("#mSheetHost"); if (!host) return;
    if (!sheet) { host.innerHTML = ""; document.body.classList.remove("m-locked"); return; }
    document.body.classList.add("m-locked");
    host.innerHTML = `<div class="m-scrim" data-m="closesheet"></div>
      <div class="m-sheet" role="dialog" aria-label="${sheet === "tools" ? "Runs and tools" : "Evidence details"}">
        <span class="m-grab" aria-hidden="true"></span>
        <button type="button" class="m-sheet-close" data-m="closesheet" aria-label="Close">✕</button>
        <div class="m-sheet-body">${sheet === "tools" ? toolsSheet() : detailsSheet()}</div></div>`;
    bind(host);
    const s = M("#mSearch", host);
    if (s) s.oninput = () => { state.search = s.value; state.focus = null; stopReplay(false);
      const y = scrollY; renderMain(y); };
  }
  function renderOverlay() {
    const host = M("#mOverlay"); if (!host) return;
    host.innerHTML = presenting != null ? presentHtml() : graphOpen ? graphHtml() : "";
    document.body.classList.toggle("m-locked", !!host.innerHTML || !!sheet);
    bind(host);
    if (graphOpen) initGraph();
  }
  function applyGraph() {
    const w = M("#mGraphWorld");
    if (w) w.style.transform = `translate(${g.x}px,${g.y}px) scale(${g.k})`;
  }
  function fitGraph() {
    const v = M("#mGraphView"); if (!v) return;
    const r = run(), H = 120 + (r ? r.deps.length : 8) * 64;
    g.k = Math.min(v.clientWidth / 980, v.clientHeight / H, 1.2);
    g.x = Math.max(0, (v.clientWidth - 980 * g.k) / 2);
    g.y = Math.max(0, (v.clientHeight - H * g.k) / 2);
    applyGraph();
  }
  function initGraph() {
    const v = M("#mGraphView"); if (!v) return;
    /* open readable, not fitted into illegibility: Fit is one tap */
    if (v.clientWidth < 700) { const r = run();
      g = { x: 10, k: .68, y: Math.max(10, (v.clientHeight - (120 + (r ? r.deps.length : 8) * 64) * .68) / 2) };
      applyGraph(); } else fitGraph();
    const pts = new Map(); let last = null, moved = false;
    v.addEventListener("pointerdown", (e) => { v.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]); moved = false;
      last = { x: e.clientX, y: e.clientY, d: 0 }; });
    v.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (last.d) { g.k = Math.max(.25, Math.min(2.4, g.k * d / last.d)); moved = true; }
        last.d = d;
      } else if (last) {
        const dx = e.clientX - last.x, dy = e.clientY - last.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
        g.x += dx; g.y += dy; last.x = e.clientX; last.y = e.clientY;
      }
      applyGraph();
    });
    const up = (e) => { pts.delete(e.pointerId); if (last) last.d = 0; };
    v.addEventListener("pointerup", up); v.addEventListener("pointercancel", up);
    MA("[data-gcase]", v).forEach((el) => el.addEventListener("click", () => {
      if (moved) return;
      graphOpen = false; focusCase(el.dataset.gcase); renderOverlay(); renderMain("top");
    }));
  }

  function act(name) {
    const y = scrollY;
    if (name === "tools") { sheet = "tools"; renderSheet(); }
    else if (name === "details") { state.inspector = true; sheet = "details"; renderSheet(); }
    else if (name === "closesheet") { sheet = null; renderSheet(); }
    else if (name === "back") { focusCase(null); renderMain("top"); }
    else if (name === "totrace") { setMode("trace"); renderMain("top"); }
    else if (name === "live") { sheet = null; renderSheet(); openLive(); }
    else if (name === "recorded") { setRun("demo"); renderMain("top"); }
    else if (name === "clearfilter") { state.query = "all"; state.search = ""; layout(); renderMain("top"); }
    else if (name === "lens") { state.lens = !state.lens; renderChrome(); layout(); renderDossier(); renderMain(y); renderSheet(); }
    else if (name === "motion") { state.motionOff = !state.motionOff;
      document.body.classList.toggle("motion-off", state.motionOff); renderChrome(); renderSheet(); }
    else if (name === "replay") { sheet = null; renderSheet(); state.focus = null; state.replay = 0; layout(); renderMain("top"); }
    else if (name === "rprev" || name === "rnext") {
      state.replay = Math.max(0, Math.min(3, state.replay + (name === "rnext" ? 1 : -1))); layout(); renderMain(y); }
    else if (name === "rexit") { stopReplay(); renderMain(y); }
    else if (name === "graph") { sheet = null; renderSheet(); graphOpen = true; renderOverlay(); }
    else if (name === "gclose") { graphOpen = false; renderOverlay(); }
    else if (name === "gfit") fitGraph();
    else if (name === "gin" || name === "gout") {
      g.k = Math.max(.25, Math.min(2.4, g.k * (name === "gin" ? 1.3 : 1 / 1.3))); applyGraph(); }
    else if (name === "present") { sheet = null; renderSheet(); presenting = 0; renderOverlay(); }
    else if (name === "pclose") { presenting = null; renderOverlay(); }
    else if (name === "pprev") { presenting = Math.max(0, presenting - 1); renderOverlay(); }
    else if (name === "pnext") { presenting = presenting === 5 ? null : presenting + 1; renderOverlay(); }
  }
  function bind(scope) {
    MA("[data-m]", scope).forEach((b) => b.onclick = (e) => {
      if (b.classList.contains("m-scrim") && e.target !== b) return;
      act(b.dataset.m); });
    MA("[data-case]", scope).forEach((b) => b.onclick = () => { focusCase(b.dataset.case); renderMain("top"); });
    MA("[data-step]", scope).forEach((b) => b.onclick = () => {
      const y = scrollY; state.step = +b.dataset.step; layout(true); renderDossier(); renderMain(y); });
    MA("[data-trace]", scope).forEach((b) => b.onclick = () => {
      const y = scrollY; state.traceSel = state.traceSel === b.dataset.trace ? state.traceSel : b.dataset.trace;
      renderTraceTerritory(); renderMain(y); });
    MA("[data-dstep]", scope).forEach((b) => b.onclick = () => {
      const y = scrollY; state.diffStep = +b.dataset.dstep; renderDiffTerritory(); renderMain(y); });
    MA("[data-run]", scope).forEach((b) => b.onclick = () => {
      sheet = null; setRun(b.dataset.run); renderSheet(); renderMain("top");
      if (b.dataset.run === "live") loadLiveStatus().then(() => mq.matches && renderMain()); });
    MA("[data-query]", scope).forEach((b) => b.onclick = () => {
      state.query = b.dataset.query; state.focus = null; stopReplay(false);
      if (state.query === "unchecked") state.gapOpen = true;
      renderChrome(); layout(); renderDossier(); renderMain("top"); renderSheet(); });
    MA("[data-zoom]", scope).forEach((b) => b.onclick = () => {
      state.zoom = b.dataset.zoom; state.focus = null; stopReplay(false);
      if (state.zoom === "detail") state.gapOpen = true;
      if (state.zoom === "map") state.gapOpen = false;
      renderChrome(); layout(); renderDossier(); renderMain(); renderSheet(); });
    MA("[data-pr]", scope).forEach((b) => b.onclick = () => { presenting = +b.dataset.pr; renderOverlay(); });
  }

  function render() {
    if (!mq.matches) { root.innerHTML = ""; document.body.classList.remove("m-locked"); return; }
    root.innerHTML = `
      <header class="m-top">
        <button type="button" class="m-brand" data-navhome aria-label="PatchTrace cases">
          <svg class="mark" viewBox="0 0 28 28" aria-hidden="true">
            <path d="M3 7h9M3 14h14M3 21h7" fill="none" stroke="currentColor" stroke-width="1.8"/>
            <circle cx="15" cy="7" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/>
            <path d="M20 11l3 3-3 3-3-3z" fill="currentColor"/>
            <circle cx="13" cy="21" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2.5 2"/></svg>
          <span><strong>PatchTrace</strong><small>AGENT FORENSICS</small></span></button>
        <span class="m-pill" id="mPill"></span>
        <button type="button" class="m-tools" data-m="tools" aria-label="Runs and tools">Tools</button>
      </header>
      <main id="mMain"></main>
      <nav class="m-nav" aria-label="Studio">
        ${[["investigate", "Cases", "◉"], ["trace", "Trace", "⌁"], ["diff", "Tokens", "≋"]]
          .map(([m, t, i]) => `<button type="button" data-nav="${m}"><i aria-hidden="true">${i}</i>${t}</button>`).join("")}
        <button type="button" data-m="live"><i aria-hidden="true">▶</i>Live run</button>
      </nav>
      <div id="mSheetHost"></div><div id="mOverlay"></div>`;
    M("[data-navhome]").onclick = () => { setMode("investigate"); renderMain("top"); };
    MA("[data-nav]").forEach((b) => b.onclick = () => { setMode(b.dataset.nav); renderMain("top"); });
    MA(".m-top [data-m], .m-nav [data-m]").forEach((b) => b.onclick = () => act(b.dataset.m));
    renderMain();
    if (sheet) renderSheet();
    if (graphOpen || presenting != null) renderOverlay();
  }
  mq.addEventListener("change", () => {
    /* Crossing the breakpoint keeps the shared state exactly as it is:
       the same run, mode, case, station and filters, re-laid-out. */
    if (!mq.matches) { sheet = null; graphOpen = false; presenting = null;
      renderChrome(); $("#canvas").classList.add("placing"); layout(true); renderDossier();
      if (state.mode !== "investigate") flyTo(modeCam(state.mode), 0); }
    render();
  });
  /* A finished live run lands through setRun("live") in the shared
     client; pick the result up here without polling the server. */
  const liveSheet = $("#liveSheet");
  new MutationObserver(() => {
    if (mq.matches && liveSheet.hidden && state.runId === "live") renderMain();
  }).observe(liveSheet, { attributes: true, attributeFilter: ["hidden"] });
  render();
  window.__mobile = { render, get graph() { return g; } };
})();
