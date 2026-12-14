#!/usr/bin/env node
/* Overlap DURING and after motion on the paths the earlier frame
   tests never walked. A separate review probe at 1440 found three
   real bugs the focus-path sampler could not see: Detail zoom text
   printing through "14 found" for about 20 frames (and head-source
   through MANIFEST once settled), the sheaf's "Show less" button
   covering Flask-Cors' plan value with Tools open, and a settled
   case-to-case switch stacking names for about 3 frames while the
   evidence card was still translucent enough to read text through.

   Same strict line as motion-continuity.mjs, never loosened: both
   texts at effective opacity >= .06 and more than 24px2 shared.
   The sampler now also reads Detail-only text (cap, more, pst, case
   version, the four station records), the sheaf button and fact,
   every card field, heads, band and presentation caption, at 1440
   and 1920, through Tools, gap open/close, Map/Evidence/Detail and
   Fit, gap toggling inside Detail, query, search, settled switches
   between several cases, query from focus, and all six presentation
   stages.

   Occlusion is only occlusion when the surface is really opaque in
   that frame: a card, the sheaf fact or the presentation caption at
   effective opacity >= .99 with a solid background, covering the
   whole shared rectangle. A card still fading in occludes nothing,
   and text read through a translucent card is checked on its own,
   even when it happens not to touch the card's own text.
   Continuity is not traded away: at least 3 canvas texts clearly
   visible (>= .35, the motion-continuity set) in every frame, and
   the chosen case's wire followable (>= .5) whenever it is on
   screen during focus and case switches.
   Boxes are the rendered text itself (a Range over the contents,
   clipped by any scrolling or hidden ancestor), not the wide block
   around it, so a short title in a wide column is not a clash and
   a field scrolled out of its card is not on screen.
   Limits, honestly: selected elements, not every pixel; overlap
   of 24px2 or less, or under .06 opacity, is not counted; the
   floating camera pill and the top/context chrome are not sampled
   as canvas text; DOM clicks on the real handlers so marks and
   frames share one clock; one recorded run, two window sizes.
   Usage: flock /tmp/patchtrace-chromium.lock node tests/motion-overlap.mjs [root] */
import fs from "node:fs";
import net from "node:net";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT, launchBrowser, makeChecker } from "./browser-harness.mjs";

const root = path.resolve(process.argv[2] || ROOT);
const port = await new Promise((res) => { const s = net.createServer();
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const venv = path.join(ROOT, "..", ".venv", "bin", "python");
const env = { ...process.env, PORT: String(port), NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" };
delete env.GEMINI_API_KEY; delete env.SENTRY_DSN; delete env.NODE_USE_ENV_PROXY;
const child = spawn(fs.existsSync(venv) ? venv : "python3", [path.join(root, "app.py")],
  { cwd: root, env, stdio: "ignore" });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; ; i++) {
  try { await new Promise((res, rej) => http.get(base + "/healthz", (r) => { r.resume(); r.on("end", res); }).on("error", rej)); break; }
  catch { if (i > 100) throw new Error("server did not start"); await new Promise((r) => setTimeout(r, 100)); }
}

const sampler = () => {
  window.__phase = "load"; window.__samples = [];
  let cache = new Map();
  const eff = (e) => {
    if (cache.has(e)) return cache.get(e);
    let o = 1;
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden") { o = 0; break; }
      o *= +s.opacity; if (!o) break; }
    cache.set(e, o); return o; };
  const box = (e) => { const b = e.getBoundingClientRect();
    return [b.left, b.top, b.right, b.bottom].map((x) => Math.round(x * 10) / 10); };
  const textBox = (e) => {
    const r = document.createRange(); r.selectNodeContents(e);
    let b = r.getBoundingClientRect();
    if (b.width <= 2 || b.height <= 2) b = e.getBoundingClientRect();
    let out = [b.left, b.top, b.right, b.bottom];
    for (let n = e.parentElement; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (/hidden|auto|scroll/.test(cs.overflowX + cs.overflowY)) {
        const c = n.getBoundingClientRect();
        out = [Math.max(out[0], c.left), Math.max(out[1], c.top),
          Math.min(out[2], c.right), Math.min(out[3], c.bottom)]; } }
    return out.map((x) => Math.round(x * 10) / 10); };
  const grab = (out, sel, name) => document.querySelectorAll(sel).forEach((e, i) => {
    const o = eff(e), b = textBox(e);
    if (o > .02 && b[2] - b[0] > 2 && b[3] - b[1] > 2)
      out.push({ id: name(e, i), b, o: Math.round(o * 1000) / 1000,
        card: !!e.closest(".card") }); });
  const PRESENT = ".strand .nm,.strand .pin .val,.strand .pin-st,#canvasHead h1,"
    + "#canvasHead .head-find p,.focus-head h1,.focus-head .sub,.card .k,.card .big,"
    + ".group .g-label,.station-head h2,.bundle-fact strong,.band-label,.territory h1,"
    + ".territory .lede,.trace-id,.territory .note,.detail b,.pr-caption h1,.pr-caption p,.empty h1,.empty p";
  const tick = (t) => {
    requestAnimationFrame(tick);
    if (!document.querySelector(".strand") && !document.querySelector(".empty")) return;
    cache = new Map();
    const texts = [], wires = [], strands = [], surfaces = [];
    const pin = (e) => e.closest(".strand").dataset.case + ":" + e.closest(".pin").dataset.pin;
    grab(texts, ".strand .nm", (e) => "nm:" + e.closest(".strand").dataset.case);
    grab(texts, ".strand .ver", (e) => "ver:" + e.closest(".strand").dataset.case);
    grab(texts, ".strand .pin .val", (e) => "val:" + pin(e));
    grab(texts, ".strand .pin .cap", (e) => "cap:" + pin(e));
    grab(texts, ".strand .pin .more", (e) => "more:" + pin(e));
    grab(texts, ".strand .pin .pst", (e) => "pst:" + pin(e));
    grab(texts, ".strand .pin-st", (e) => "pinst:" + pin(e));
    grab(texts, ".group .g-label", (e) => "group:" + e.closest(".group").dataset.group);
    grab(texts, ".station-head .no", (e) => "stno:" + e.closest(".station-head").dataset.st);
    grab(texts, ".station-head h2", (e) => "st:" + e.closest(".station-head").dataset.st);
    grab(texts, ".station-head .what", (e) => "stwhat:" + e.closest(".station-head").dataset.st);
    grab(texts, ".station-head .meta", (e) => "stmeta:" + e.closest(".station-head").dataset.st);
    grab(texts, "#canvasHead h1", () => "head-h1");
    grab(texts, "#canvasHead .head-source", () => "head-source");
    grab(texts, "#canvasHead .head-note", () => "head-note");
    grab(texts, "#canvasHead .head-find p", () => "head-find");
    grab(texts, "#canvasHead .head-action", () => "head-action");
    grab(texts, ".focus-head h1", () => "focus-h1");
    grab(texts, ".focus-head .sub", () => "focus-sub");
    grab(texts, ".focus-head .crumb span", () => "focus-crumb");
    grab(texts, "#backBtn", () => "back-btn");
    grab(texts, "#inspectorBtn", () => "inspector-btn");
    grab(texts, ".card .k", (e) => "cardk" + e.closest(".card").dataset.step);
    grab(texts, ".card .big", (e) => "cardbig" + e.closest(".card").dataset.step);
    grab(texts, ".card > p", (e) => "cardp" + e.closest(".card").dataset.step);
    grab(texts, ".card .fact", (e) => "cardfact" + e.closest(".card").dataset.step);
    grab(texts, ".card .extra", (e) => "cardextra" + e.closest(".card").dataset.step);
    grab(texts, ".card .evtag", (e) => "cardev" + e.closest(".card").dataset.step);
    grab(texts, ".bundle-fact b", () => "bundle-n");
    grab(texts, ".bundle-fact strong", () => "bundle");
    grab(texts, ".bundle-fact small", () => "bundle-small");
    grab(texts, ".bundle-btn", () => "bundle-btn");
    grab(texts, ".band-label", () => "band");
    grab(texts, ".territory h1", (e, i) => "terr-h1-" + i);
    grab(texts, ".territory .lede", (e, i) => "terr-lede-" + i);
    grab(texts, ".trace-id", (e, i) => "trace-id-" + i);
    grab(texts, ".territory .note", (e, i) => "terr-note-" + i);
    grab(texts, ".root-cap", (e, i) => "root-cap-" + i);
    grab(texts, ".idle-cap", () => "idle-cap");
    grab(texts, ".pr-caption .pr-no", () => "pr-no");
    grab(texts, ".pr-caption h1", () => "pr-h1");
    grab(texts, ".pr-caption p", () => "pr-p");
    grab(texts, ".pr-top span", (e, i) => "pr-top-" + i);
    grab(texts, ".replay .r-step", () => "replay-step");
    grab(texts, ".empty h1", () => "empty-h1");
    grab(texts, ".empty p", (e, i) => "empty-p-" + i);
    grab(texts, "#dossier h2", () => "dossier-h2");
    grab(texts, ".detail b", (e, i) => "detail-b-" + i);
    grab(texts, ".diff-grid h3", (e, i) => "diff-h3-" + i);
    grab(wires, ".strand .wire", (e) => e.closest(".strand").dataset.case);
    document.querySelectorAll(".strand").forEach((e) =>
      strands.push({ id: e.dataset.case, b: box(e), o: Math.round(eff(e) * 100) / 100 }));
    /* surfaces that can occlude, with the alpha of their own ground */
    const surface = (e, id) => { const bg = getComputedStyle(e).backgroundColor;
      const m = bg.match(/^rgba\(([^)]+)\)$/);
      surfaces.push({ id, b: box(e), o: Math.round(eff(e) * 1000) / 1000,
        alpha: m ? parseFloat(m[1].split(",")[3]) : 1 }); };
    document.querySelectorAll(".card").forEach((e) => surface(e, "card" + e.dataset.step));
    document.querySelectorAll(".pr-caption").forEach((e) => surface(e, "pr-caption"));
    document.querySelectorAll(".bundle-fact").forEach((e) => surface(e, "bundle-fact"));
    document.querySelectorAll(".pr-top").forEach((e) => surface(e, "pr-top"));
    document.querySelectorAll(".replay.on").forEach((e) => surface(e, "replay"));
    let present = 0;
    document.querySelectorAll(PRESENT).forEach((e) => { const b = e.getBoundingClientRect();
      if (eff(e) >= .35 && b.width > 2 && b.height > 2 && b.right > 0 && b.bottom > 0
        && b.left < innerWidth && b.top < innerHeight) present++; });
    const wEl = document.querySelector("#world");
    const m = wEl ? new DOMMatrixReadOnly(getComputedStyle(wEl).transform) : new DOMMatrixReadOnly();
    const cv = document.querySelector("#canvas").getBoundingClientRect();
    window.__samples.push({ t: Math.round(t), ph: window.__phase, texts, wires,
      strands, surfaces, present, vp: [innerWidth, innerHeight],
      cam: [Math.round(m.e * 10) / 10, Math.round(m.f * 10) / 10, m.a],
      cv: [cv.left, cv.top, cv.width, cv.height] });
  };
  requestAnimationFrame(tick);
};

const browser = await launchBrowser();
const runs = {};
try {
  for (const [w, h] of [[1440, 900], [1920, 1080]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h },
      locale: "en-US", timezoneId: "Asia/Jakarta" });
    const page = await ctx.newPage();
    await page.addInitScript(sampler);
    const act = async (name, sel, wait) => {
      await page.evaluate(([n, s]) => { window.__phase = n;
        if (s) document.querySelector(s)?.click(); }, [name, sel]);
      await page.waitForTimeout(wait);
    };
    const search = async (name, value, wait) => {
      await page.evaluate(([n, v]) => { window.__phase = n;
        const s = document.querySelector("#search");
        s.value = v; s.dispatchEvent(new Event("input", { bubbles: true })); }, [name, value]);
      await page.waitForTimeout(wait);
    };
    await page.goto(base, { waitUntil: "commit" });
    await page.waitForTimeout(1100);
    await act("tools-open", "#toolsBtn", 1000);
    await act("gap-open", "#gapOpenBtn", 1100);            // Tools + sheaf: the button bug
    await act("gap-close", "#gapOpenBtn", 1100);
    await act("zoom-detail", '[data-zoom="detail"]', 1300); // the Detail bug
    await act("detail-fit", "#camFit", 900);
    await act("detail-gap-close", "#gapOpenBtn", 1200);
    await act("detail-gap-open", "#gapOpenBtn", 1200);
    await act("zoom-evidence", '[data-zoom="evidence"]', 1200);
    await act("zoom-map", '[data-zoom="map"]', 1200);
    await act("map-fit", "#camFit", 800);
    await act("zoom-detail-from-map", '[data-zoom="detail"]', 1300);
    await act("zoom-evidence-2", '[data-zoom="evidence"]', 1200);
    await act("query-unchecked", '[data-query="unchecked"]', 1100);
    await act("query-found", '[data-query="found"]', 1000);
    await act("query-flagged", '[data-query="flagged"]', 900);
    await act("query-all", '[data-query="all"]', 1000);
    await search("search-guni", "guni", 1000);
    await search("search-clear", "", 900);
    await act("lens-off", "#lensBtn", 800);
    await act("lens-on", "#lensBtn", 800);
    await act("replay-0", "#replayBtn", 900);
    for (let i = 1; i <= 3; i++) await act("replay-" + i, "#rNext", 800);
    await act("replay-exit", "#rExit", 900);
    /* a real drag and a real wheel, then Fit */
    await page.evaluate(() => { window.__phase = "pan"; });
    await page.mouse.move(w * .5, h * .55); await page.mouse.down();
    await page.mouse.move(w * .42, h * .42, { steps: 12 }); await page.mouse.up();
    await page.waitForTimeout(500);
    await page.evaluate(() => { window.__phase = "wheel-zoom"; });
    await page.mouse.move(w * .5, h * .5); await page.mouse.wheel(0, -420);
    await page.waitForTimeout(700);
    await act("pan-fit", "#camFit", 900);
    await act("cam-in", "#camIn", 700);
    await act("cam-out", "#camOut", 700);
    await act("cam-fit-2", "#camFit", 800);
    await act("tools-close", "#toolsBtn", 1000);
    await act("tools-reopen", "#toolsBtn", 1000);
    /* every case, every group: in and back out, settled each time */
    for (const name of ["Flask", "Werkzeug", "Flask-Cors", "Flask-RESTful",
        "gunicorn", "itsdangerous", "python-decouple", "click"]) {
      await act("case-in-" + name, `[data-case="${name}"]`, 1150);
      await act("case-out-" + name, "#backBtn", 1000);
    }
    await act("focus-flask", '[data-case="Flask"]', 1300);
    for (let i = 0; i <= 3; i++) await act("step-" + i, `[data-step="${i}"]`, 750);
    await act("step-back", "#stepPrev", 750);
    await act("details-open", "#inspectorBtn", 1000);
    await act("details-step", '[data-step="0"]', 850);
    await act("details-close", "#inspectorBtn", 1000);
    await act("switch-restful", '[data-case="Flask-RESTful"]', 1400); // the switch bug
    await act("switch-click", '[data-case="click"]', 1400);
    await act("switch-werkzeug", '[data-case="Werkzeug"]', 1400);
    await act("switch-gunicorn", '[data-case="gunicorn"]', 1400);
    await act("switch-flask", '[data-case="Flask"]', 1400);
    await act("query-from-focus", '[data-query="unchecked"]', 1300);
    await act("query-all-2", '[data-query="all"]', 1000);
    await act("trace", '[data-mode="trace"]', 1400);
    await act("trace-v1", '[data-trace="v1"]', 850);
    await act("trace-v2", '[data-trace="v2"]', 850);
    await act("trace-demo", '[data-trace="demo"]', 850);
    await act("tokens", '[data-mode="diff"]', 1400);
    await act("diff-step-1", '[data-dstep="1"]', 750);
    await act("diff-step-4", '[data-dstep="4"]', 750);
    await act("home", '[data-mode="investigate"]', 1500);
    /* keyboard only: Enter on a case, arrows, Escape, mode keys */
    await page.evaluate(() => { window.__phase = "kb-focus";
      document.querySelector('[data-case="Werkzeug"]').focus(); });
    await page.keyboard.press("Enter"); await page.waitForTimeout(1200);
    await page.evaluate(() => { window.__phase = "kb-step"; });
    await page.keyboard.press("ArrowLeft"); await page.waitForTimeout(750);
    await page.evaluate(() => { window.__phase = "kb-escape"; });
    await page.keyboard.press("Escape"); await page.waitForTimeout(1100);
    await page.evaluate(() => { window.__phase = "kb-trace"; });
    await page.keyboard.press("2"); await page.waitForTimeout(1400);
    await page.evaluate(() => { window.__phase = "kb-home"; });
    await page.keyboard.press("1"); await page.waitForTimeout(1500);
    /* interruptions: rapid clicks, Escape mid-crossing, resize
       mid-crossing, Motion off mid-crossing and then in charge */
    await page.evaluate(() => { window.__phase = "rapid"; });
    for (const sel of ['[data-case="Werkzeug"]', '[data-case="Flask"]', '[data-mode="trace"]',
        '[data-mode="diff"]', '[data-mode="investigate"]', '[data-case="click"]', '[data-case="Werkzeug"]']) {
      await page.evaluate((x) => document.querySelector(x)?.click(), sel);
      await page.waitForTimeout(130);
    }
    await page.waitForTimeout(1400);
    await act("rapid-back", "#backBtn", 1100);
    await page.evaluate(() => { window.__phase = "interrupt-escape";
      document.querySelector('[data-case="Werkzeug"]').click(); });
    await page.waitForTimeout(150);
    await page.keyboard.press("Escape"); await page.waitForTimeout(1300);
    await page.evaluate(() => { window.__phase = "resize-mid-focus";
      document.querySelector('[data-case="Werkzeug"]').click(); });
    await page.waitForTimeout(150);
    await page.setViewportSize(w === 1440 ? { width: 1920, height: 1080 } : { width: 1440, height: 900 });
    await page.waitForTimeout(1100);
    await page.evaluate(() => { window.__phase = "resize-back"; });
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(900);
    await act("resize-exit", "#backBtn", 1100);
    await page.evaluate(() => { window.__phase = "interrupt-motion-off";
      document.querySelector('[data-case="Werkzeug"]').click(); });
    await page.waitForTimeout(150);
    await page.evaluate(() => document.querySelector("#motionBtn").click());
    await page.waitForTimeout(600);
    await act("motion-off-exit", "#backBtn", 600);
    await act("motion-off-detail", '[data-zoom="detail"]', 700);
    await act("motion-off-evidence", '[data-zoom="evidence"]', 700);
    await act("motion-off-focus", '[data-case="gunicorn"]', 600);
    await act("motion-off-back", "#backBtn", 600);
    await act("motion-on", "#motionBtn", 700);
    await act("present-0", "#presentBtn", 1300);
    for (let i = 1; i <= 5; i++) await act("present-" + i, "#prNext", 1300);
    await page.evaluate(() => { window.__phase = "present-exit"; });
    await page.keyboard.press("Escape"); await page.waitForTimeout(1400);
    await act("live-empty", '[data-run="live"]', 1000);
    await act("demo-return", '[data-run="demo"]', 1100);
    runs[w] = await page.evaluate(() => window.__samples);
    await ctx.close();
  }
  { /* reduced motion is its own context, instant by design */
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce", locale: "en-US", timezoneId: "Asia/Jakarta" });
    const page = await ctx.newPage();
    await page.addInitScript(sampler);
    const act = async (name, sel, wait) => {
      await page.evaluate(([n, x]) => { window.__phase = n;
        if (x) document.querySelector(x)?.click(); }, [name, sel]);
      await page.waitForTimeout(wait); };
    await page.goto(base, { waitUntil: "commit" });
    await page.waitForTimeout(800);
    await act("rm-tools", "#toolsBtn", 500);
    await act("rm-gap-open", "#gapOpenBtn", 500);
    await act("rm-detail", '[data-zoom="detail"]', 600);
    await act("rm-evidence", '[data-zoom="evidence"]', 500);
    await act("rm-focus", '[data-case="Flask"]', 600);
    await act("rm-switch", '[data-case="Flask-RESTful"]', 600);
    await act("rm-step", '[data-step="0"]', 500);
    await act("rm-details", "#inspectorBtn", 600);
    await act("rm-details-close", "#inspectorBtn", 500);
    await act("rm-back", "#backBtn", 500);
    await act("rm-trace", '[data-mode="trace"]', 600);
    await act("rm-tokens", '[data-mode="diff"]', 600);
    await act("rm-home", '[data-mode="investigate"]', 600);
    await act("rm-present-0", "#presentBtn", 700);
    for (let i = 1; i <= 5; i++) await act("rm-present-" + i, "#prNext", 650);
    await page.evaluate(() => { window.__phase = "rm-present-exit"; });
    await page.keyboard.press("Escape"); await page.waitForTimeout(700);
    await act("rm-live-empty", '[data-run="live"]', 600);
    runs["1440-reduced"] = await page.evaluate(() => window.__samples);
    await ctx.close();
  }
} finally { await browser.close(); child.kill(); }

const { check, finish } = makeChecker();
const rect = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]),
  Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const area = (r) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const onScreen = (s, b) => b[2] > 0 && b[3] > 0 && b[0] < s.vp[0] && b[1] < s.vp[1];
const show = (o, n = 24) => Object.entries(o)
  .sort((a, b) => b[1].frames - a[1].frames || b[1].a - a[1].a).slice(0, n)
  .map(([k, v]) => `${k} ${v.a}px2 x${v.frames}f o${v.o}`).join("; ");
console.log(`root ${root}`);

for (const [w, samples] of Object.entries(runs)) {
  const phases = [...new Set(samples.map((s) => s.ph))];
  const clashes = {}, through = {};
  for (const s of samples) {
    const eye = s.texts.filter((x) => x.o >= .06 && onScreen(s, x.b));
    const opaque = s.surfaces.filter((x) => x.o >= .99 && x.alpha >= 1);
    const covered = (r) => opaque.some((x) => x.b[0] <= r[0] + 1 && x.b[1] <= r[1] + 1
      && x.b[2] >= r[2] - 1 && x.b[3] >= r[3] - 1);
    for (let i = 0; i < eye.length; i++) for (let j = i + 1; j < eye.length; j++) {
      const r = rect(eye[i].b, eye[j].b), a = area(r);
      if (a > 24 && !covered(r)) {
        const k = `${s.ph} ${eye[i].id} x ${eye[j].id}`;
        const c = clashes[k] || (clashes[k] = { a: 0, frames: 0, o: "" });
        c.frames++;
        if (a > c.a) { c.a = Math.round(a); c.o = eye[i].o + "/" + eye[j].o; } }
    }
    /* text behind a card that is not yet opaque is read through it,
       whether or not it touches the card's own text */
    for (const c of s.surfaces.filter((x) => x.id.startsWith("card")
        && x.o >= .06 && x.o < .99 && onScreen(s, x.b)))
      for (const x of eye.filter((y) => !y.card && !y.id.startsWith("pr-"))) {
        const a = area(rect(c.b, x.b));
        if (a > 24) { const k = `${s.ph} ${x.id} through ${c.id}`;
          const d = through[k] || (through[k] = { a: 0, frames: 0, o: "" });
          d.frames++;
          if (a > d.a) { d.a = Math.round(a); d.o = x.o + "/" + c.o; } }
      }
  }
  const minPresent = {};
  for (const ph of phases)
    minPresent[ph] = Math.min(...samples.filter((s) => s.ph === ph).map((s) => s.present));
  console.log(`  ${w}: ${samples.length} frames, ${phases.length} phases: ${phases.join(" ")}`);
  console.log(`  ${w} min clearly-visible: `
    + Object.entries(minPresent).map(([k, v]) => `${k}=${v}`).join(" "));
  console.log(`  ${w} clash pairs ${Object.keys(clashes).length}`);
  for (const [k, v] of Object.entries(clashes)) console.log(`    CLASH ${w} ${k} ${v.a}px2 x${v.frames}f o${v.o}`);
  console.log(`  ${w} through-card pairs ${Object.keys(through).length}`);
  for (const [k, v] of Object.entries(through)) console.log(`    THROUGH ${w} ${k} ${v.a}px2 x${v.frames}f o${v.o}`);
  check(`${w}: no eye-visible text overlap (>=.06, >24px2) in any sampled frame`,
    !Object.keys(clashes).length, show(clashes, 8) || "0 clashes");
  check(`${w}: no text read through a card that is not yet opaque`,
    !Object.keys(through).length, show(through, 8) || "0");
  check(`${w}: no blank frame, at least 3 canvas texts clearly visible`,
    Object.values(minPresent).every((v) => v >= 3),
    "worst " + Math.min(...Object.values(minPresent)));
  const anchorBad = [];
  for (const [ph, id] of [["focus-flask", "Flask"], ["switch-restful", "Flask-RESTful"],
      ["switch-click", "click"], ["switch-werkzeug", "Werkzeug"],
      ["switch-gunicorn", "gunicorn"], ["switch-flask", "Flask"],
      ...["Flask", "Werkzeug", "Flask-Cors", "Flask-RESTful", "gunicorn",
        "itsdangerous", "python-decouple", "click"].map((n) => ["case-in-" + n, n]),
      ["rm-focus", "Flask"], ["rm-switch", "Flask-RESTful"]]
      .filter(([ph]) => phases.includes(ph))) {
    let seen = 0, lost = 0, worst = 1;
    for (const s of samples.filter((x) => x.ph === ph)) {
      const wire = s.wires.find((x) => x.id === id);
      const st = s.strands.find((x) => x.id === id);
      if (st && onScreen(s, st.b)) { seen++;
        if (!wire || wire.o < .5) lost++; worst = Math.min(worst, wire ? wire.o : 0); } }
    console.log(`  ${w} anchor ${ph}:${id} on screen ${seen} frames, below .5 in ${lost}, worst ${worst}`);
    if (!seen || lost) anchorBad.push(`${ph} lost ${lost}/${seen}`);
  }
  check(`${w}: the chosen case's wire is followable in every frame it is on screen`,
    !anchorBad.length, anchorBad.join("; ") || "never lost");
  /* flicker, teleport and camera cut, same definitions as the
     stability round; resize, Motion off, reduced motion, a drag,
     a wheel and a rebuilt run are instant or hand-driven by design
     and are named here rather than silently passed */
  const instant = (ph) => /resize|motion-off|interrupt-motion|rm-|live-empty|demo-return|pan|wheel/.test(ph);
  const blinks = [];
  for (const ph of phases) {
    if (instant(ph) || ph === "rapid") continue;
    const ss = samples.filter((x) => x.ph === ph);
    for (const id of ss[0].strands.map((x) => x.id)) {
      let flips = 0, prev = null;
      for (const x of ss) { const y = x.strands.find((z) => z.id === id);
        const vis = !!(y && y.o > .08 && y.b[2] - y.b[0] > 2 && onScreen(x, y.b));
        if (prev !== null && vis !== prev) flips++;
        prev = vis; }
      if (flips > 2) blinks.push(`${ph}:${id} x${flips}`); } }
  let worstJump = { v: 0 }, worstCam = { v: 0 };
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i], dt = Math.max(b.t - a.t, 1);
    if (instant(b.ph)) continue;
    const cv = Math.hypot(b.cam[0] - a.cam[0], b.cam[1] - a.cam[1]) / dt;
    if (cv > worstCam.v) worstCam = { v: cv, ph: b.ph };
    if (a.ph !== b.ph) continue;
    for (const x of b.strands) { const y = a.strands.find((z) => z.id === x.id);
      if (!y || x.b[2] - x.b[0] < 2 || y.b[2] - y.b[0] < 2) continue;
      const wp = (q, z) => [(z.b[0] - q.cv[0] - q.cam[0]) / q.cam[2],
        (z.b[1] - q.cv[1] - q.cam[1]) / q.cam[2]];
      const [ax, ay] = wp(a, y), [bx, by] = wp(b, x);
      const v = Math.hypot(bx - ax, by - ay) * 16.7 / dt;
      if (v > worstJump.v) worstJump = { v, ph: b.ph, id: x.id, dt }; } }
  check(`${w}: no case flickers inside a phase`, !blinks.length,
    blinks.slice(0, 8).join("; ") || "none");
  check(`${w}: no layout teleport (<=180px per 16.7ms frame)`,
    worstJump.v <= 180, `${worstJump.v.toFixed(1)}px/frame worst (${worstJump.ph} ${worstJump.id || ""})`);
  check(`${w}: camera never cuts (<=6px/ms)`, worstCam.v <= 6,
    `${worstCam.v.toFixed(2)}px/ms worst (${worstCam.ph})`);
  check(`${w}: every phase sampled during motion`,
    phases.length >= (String(w).includes("reduced") ? 20 : 95)
      && samples.length > (String(w).includes("reduced") ? 700 : 900),
    `${samples.length} frames, ${phases.length} phases`);
}
process.exit(finish());
