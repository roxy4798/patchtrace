#!/usr/bin/env node
/* Continuity DURING motion: the screen may never go blank and the
   chosen case may never disappear. Same per-frame sampler idea as
   visual-stability.mjs (installed before any page script), covering
   load, focus in, evidence steps, focus out, Trace from a focused
   case (the 17.8s blank in the stable recording), Tokens, home, all
   six presentation stages, exit, resize, and rapid clicks.

   "Blank", measured: fewer than 3 canvas text elements on screen at
   effective opacity >= .35, from a named set (case names and values,
   station labels, both heads, evidence labels and values, group and
   band labels, the sheaf fact, territory headings/notes, the
   presentation caption). Chrome (top bar, status bar) never counts.
   "Anchor lost": the chosen case's wire is on screen below opacity
   .5 in any frame of focus-in, focus-out or the Trace flight.
   Text overlap is stricter than the stability round: effective
   opacity >= .06 for both texts and > 24px2. The old > .35 line
   passed a real mid-transition screenshot where a ghosted
   Flask-RESTful (about .19) printed through CHECKED - NONE FOUND
   (.24) -- invisible to the test, plain to the eye. .06 is below
   the quietest ghost this UI uses (.062 values) and above rounding
   noise. Evidence fields are opaque ground above the strands, so
   strand text geometrically under a card is occlusion, not a
   visible clash; card text is still checked against card text.
   Wire clashes keep > .35 (a ghost wire is a line, not text).
   Limits, honestly: selected elements, not every pixel; ghosted
   context at .24 is visible but below the .35 "clearly visible"
   line, so it cannot pass the blank check by itself; DOM clicks on
   the real handlers so marks and frames share one clock.
   Usage: flock /tmp/patchtrace-chromium.lock node tests/motion-continuity.mjs [root] */
import fs from "node:fs";
import net from "node:net";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT, launchBrowser, makeChecker } from "./browser-harness.mjs";

const root = path.resolve(process.argv[2] || ROOT);
const port = await new Promise((res) => { const s = net.createServer();
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const venv = path.join(root, "..", ".venv", "bin", "python");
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
  window.__phase = "load"; window.__samples = []; window.__marks = {};
  const eff = (e) => { let o = 1;
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden") return 0;
      o *= +s.opacity; if (!o) return 0; }
    return o; };
  const box = (e) => { const b = e.getBoundingClientRect();
    return [b.left, b.top, b.right, b.bottom].map((x) => Math.round(x * 10) / 10); };
  const grab = (out, sel, name) => document.querySelectorAll(sel).forEach((e, i) => {
    const o = eff(e), b = box(e);
    if (o > .02 && b[2] - b[0] > 2 && b[3] - b[1] > 2)
      out.push({ id: name(e, i), b, o: Math.round(o * 100) / 100 }); });
  const PRESENT = ".strand .nm,.strand .pin .val,.strand .pin-st,#canvasHead h1,"
    + "#canvasHead .head-find p,.focus-head h1,.focus-head .sub,.card .k,.card .big,"
    + ".group .g-label,.station-head h2,.bundle-fact strong,.band-label,.territory h1,"
    + ".territory .lede,.trace-id,.territory .note,.detail b,.pr-caption h1,.pr-caption p";
  const tick = (t) => {
    requestAnimationFrame(tick);
    if (!document.querySelector(".strand")) return;
    const texts = [], wires = [], strands = [], surfaces = [];
    grab(texts, ".strand .nm", (e) => "nm:" + e.closest(".strand").dataset.case);
    grab(texts, ".strand .pin .val", (e) => "val:" + e.closest(".strand").dataset.case + ":" + e.closest(".pin").dataset.pin);
    grab(texts, ".strand .pin-st", (e) => "pinst:" + e.closest(".strand").dataset.case + ":" + e.closest(".pin").dataset.pin);
    grab(texts, ".group .g-label", (e, i) => "group" + i);
    grab(texts, ".station-head h2", (e) => "st:" + e.closest(".station-head").dataset.st);
    grab(texts, "#canvasHead h1", () => "head-h1");
    grab(texts, "#canvasHead .head-find p", () => "head-find");
    grab(texts, "#canvasHead .head-source", () => "head-source");
    grab(texts, ".focus-head h1", () => "focus-h1");
    grab(texts, ".focus-head .sub", () => "focus-sub");
    grab(texts, ".card .k", (e) => "cardk" + e.closest(".card").dataset.step);
    grab(texts, ".card .big", (e) => "cardbig" + e.closest(".card").dataset.step);
    grab(texts, ".bundle-fact strong", () => "bundle");
    grab(texts, ".bundle-fact b", () => "bundle-n");
    grab(texts, ".bundle-fact small", () => "bundle-small");
    grab(texts, ".group .g-why", (e, i) => "gwhy" + i);
    grab(texts, ".band-label", () => "band");
    grab(wires, ".strand .wire", (e) => e.closest(".strand").dataset.case);
    wires.forEach((w) => { const wd = w.b[2] - w.b[0];
      w.b = [w.b[0] + wd * .24, w.b[1], w.b[0] + wd * .83, w.b[3]]; });
    document.querySelectorAll(".strand").forEach((e) =>
      strands.push({ id: e.dataset.case, b: box(e), o: Math.round(eff(e) * 100) / 100 }));
    document.querySelectorAll(".card,.pr-caption").forEach((e) => {
      const bg = getComputedStyle(e).backgroundColor;
      const mm = bg.match(/^rgba\(([^)]+)\)$/);
      surfaces.push({ b: box(e), o: Math.round(eff(e) * 1000) / 1000,
        alpha: mm ? parseFloat(mm[1].split(",")[3]) : 1 }); });
    let present = 0;
    document.querySelectorAll(PRESENT).forEach((e) => { const b = e.getBoundingClientRect();
      if (eff(e) >= .35 && b.width > 2 && b.height > 2 && b.right > 0 && b.bottom > 0
        && b.left < innerWidth && b.top < innerHeight) present++; });
    const w = document.querySelector("#world");
    const m = w ? new DOMMatrixReadOnly(getComputedStyle(w).transform) : new DOMMatrixReadOnly();
    const sel = document.querySelector(".card.sel");
    window.__samples.push({ t: Math.round(t), ph: window.__phase, texts, wires, strands, surfaces, present,
      cls: document.querySelector("#canvas").className,
      selO: sel ? Math.round(eff(sel) * 100) / 100 : null,
      cam: [Math.round(m.e * 10) / 10, Math.round(m.f * 10) / 10, m.a],
      cv: (() => { const c = document.querySelector("#canvas").getBoundingClientRect();
        return [c.left, c.top, c.width, c.height]; })(),
      vp: [innerWidth, innerHeight] });
  };
  requestAnimationFrame(tick);
};

const browser = await launchBrowser();
let samples, marks;
try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 },
    locale: "en-US", timezoneId: "Asia/Jakarta" });
  const page = await ctx.newPage();
  await page.addInitScript(sampler);
  const act = async (name, sel, wait) => {
    await page.evaluate(([n, s]) => { window.__phase = n; window.__marks[n] = performance.now();
      if (s) document.querySelector(s)?.click(); }, [name, sel]);
    await page.waitForTimeout(wait);
  };
  await page.goto(base, { waitUntil: "commit" });
  await page.waitForTimeout(1200);
  await act("focus", '[data-case="Werkzeug"]', 1000);
  await act("step", "#stepNext", 700);
  await act("step-back", '[data-step="0"]', 700);
  await act("unfocus", "#backBtn", 1000);
  await act("focus-gap", '[data-case="gunicorn"]', 1000);
  await act("unfocus-gap", "#backBtn", 1000);
  await act("focus2", '[data-case="Werkzeug"]', 1000);
  await act("trace", '[data-mode="trace"]', 1300);       // from focus: the 17.8s case
  await act("tokens", '[data-mode="diff"]', 1300);
  await act("home", '[data-mode="investigate"]', 1400);
  await act("present-0", "#presentBtn", 1100);
  for (let i = 1; i <= 5; i++) await act("present-" + i, "#prNext", 1100);
  await page.evaluate(() => { window.__phase = "present-exit"; window.__marks["present-exit"] = performance.now(); });
  await page.keyboard.press("Escape"); await page.waitForTimeout(1100);
  await page.evaluate(() => { window.__phase = "resize-1440"; window.__marks["resize-1440"] = performance.now(); });
  await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(700);
  await page.evaluate(() => { window.__phase = "resize-1920"; window.__marks["resize-1920"] = performance.now(); });
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(700);
  await page.evaluate(() => { window.__phase = "rapid"; window.__marks.rapid = performance.now(); });
  for (const sel of ['[data-case="Werkzeug"]', '[data-case="Flask"]', '[data-mode="trace"]',
    '[data-mode="diff"]', '[data-mode="investigate"]', '[data-case="click"]', '[data-case="Werkzeug"]']) {
    await page.evaluate((s) => document.querySelector(s)?.click(), sel);
    await page.waitForTimeout(130);
  }
  await page.waitForTimeout(1300);
  ({ s: samples, m: marks } = await page.evaluate(() => ({ s: window.__samples, m: window.__marks })));
  await ctx.close();
} finally { await browser.close(); child.kill(); }

const { check, finish } = makeChecker();
const phases = [...new Set(samples.map((s) => s.ph))];
console.log(`root ${root}\n${samples.length} frames, phases: ${phases.join(" ")}`);
const inter = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
  * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const onScreen = (s, b) => b[2] > 0 && b[3] > 0 && b[0] < s.vp[0] && b[1] < s.vp[1];
const minPresent = {};
for (const ph of phases)
  minPresent[ph] = Math.min(...samples.filter((s) => s.ph === ph).map((s) => s.present));
console.log("  min clearly-visible canvas texts per phase: "
  + Object.entries(minPresent).map(([k, v]) => `${k}=${v}`).join(" "));
console.log("  frames below 3: " + JSON.stringify(samples.filter((s) => s.present < 3)
  .map((s) => ({ ph: s.ph, t: s.t, present: s.present, cam: s.cam, cls: s.cls, clear: s.texts.filter((x) => x.o >= .06).map((x) => x.id + "@" + x.o + "y" + x.b[1]) })).slice(0, 10)));
check("no blank frame: at least 3 canvas texts clearly visible in every frame",
  Object.values(minPresent).every((v) => v >= 3),
  "worst " + Math.min(...Object.values(minPresent)));

const anchorBad = [];
for (const [ph, id] of [["focus", "Werkzeug"], ["unfocus", "Werkzeug"], ["focus-gap", "gunicorn"],
    ["unfocus-gap", "gunicorn"], ["focus2", "Werkzeug"], ["trace", "Werkzeug"]]) {
  const ss = samples.filter((s) => s.ph === ph);
  let seen = 0, lost = 0, worst = 1;
  for (const s of ss) { const w = s.wires.find((x) => x.id === id);
    const st = s.strands.find((x) => x.id === id);
    if (st && onScreen(s, st.b)) { seen++;
      if (!w || w.o < .5) lost++; worst = Math.min(worst, w ? w.o : 0); } }
  console.log(`  anchor ${ph}:${id} on screen ${seen} frames, below .5 in ${lost}, worst opacity ${worst}`);
  if (!seen || lost) anchorBad.push(`${ph} lost ${lost}/${seen}`);
}
check("the chosen case's wire is followable in every frame it is on screen",
  !anchorBad.length, anchorBad.join("; ") || "never lost");

const textClashes = {}, wireClashes = {};
for (const s of samples) {
  const ts = s.texts.filter((x) => x.o > .35 && onScreen(s, x.b));
  const eye = s.texts.filter((x) => x.o >= .06 && onScreen(s, x.b));
  const opaque = (s.surfaces || []).filter((x) => x.o >= .99 && x.alpha >= 1);
  for (let i = 0; i < eye.length; i++) for (let j = i + 1; j < eye.length; j++) {
    const r = [Math.max(eye[i].b[0], eye[j].b[0]), Math.max(eye[i].b[1], eye[j].b[1]),
      Math.min(eye[i].b[2], eye[j].b[2]), Math.min(eye[i].b[3], eye[j].b[3])];
    if (opaque.some((x) => x.b[0] <= r[0] + 1 && x.b[1] <= r[1] + 1
        && x.b[2] >= r[2] - 1 && x.b[3] >= r[3] - 1)) continue;
    const a = inter(eye[i].b, eye[j].b);
    if (a > 24) { const k = `${s.ph} ${eye[i].id} x ${eye[j].id}`;
      if (!textClashes[k] || a > textClashes[k].a)
        textClashes[k] = { a: Math.round(a), t: s.t, o: eye[i].o + "/" + eye[j].o }; }
  }
  for (const w of s.wires.filter((x) => x.o > .35 && onScreen(s, x.b)))
    for (const x of ts) {
      if (x.id.endsWith(":" + w.id) || x.id.startsWith("val:" + w.id + ":")
        || x.id.startsWith("st:") || x.id.startsWith("group") || x.id.startsWith("bundle") // bundle fact has opaque canvas ground
        || x.id.startsWith("card")) continue;   // cards are opaque, above the wires
      const a = inter(w.b, x.b);
      if (a > 24) { const k = `${s.ph} wire:${w.id} x ${x.id}`;
        if (!wireClashes[k] || a > wireClashes[k].a) wireClashes[k] = { a: Math.round(a), t: s.t }; }
    }
}
const show = (o) => Object.entries(o).sort((a, b) => b[1].a - a[1].a).slice(0, 60)
  .map(([k, v]) => `${k} ${v.a}px2@t${v.t}${v.o ? " o" + v.o : ""}`).join("; ");
check("no eye-visible text/text overlap (>=.06 opacity) in any sampled frame", !Object.keys(textClashes).length,
  show(textClashes) || "0 clashes");
check("no wire runs through another case or a head", !Object.keys(wireClashes).length,
  show(wireClashes) || "0 clashes");

const blinks = [];
for (const ph of phases) {
  const ss = samples.filter((s) => s.ph === ph);
  for (const id of ss[0].strands.map((x) => x.id)) {
    let flips = 0, prev = null;
    for (const s of ss) { const x = s.strands.find((y) => y.id === id);
      const vis = x && x.o > .08 && onScreen(s, x.b);
      if (prev !== null && vis !== prev) flips++;
      prev = vis; }
    if (flips > 2 && ph !== "rapid") blinks.push(`${ph}:${id} x${flips}`);
  }
}
check("no case flickers inside a phase (rapid is seven clicks, not one phase)",
  !blinks.length, blinks.join("; ") || "none");

let worstJump = { v: 0 }, worstCam = { v: 0 };
for (let i = 1; i < samples.length; i++) {
  const a = samples[i - 1], b = samples[i], dt = Math.max(b.t - a.t, 1);
  if (b.ph.startsWith("resize")) continue;
  const cv = Math.hypot(b.cam[0] - a.cam[0], b.cam[1] - a.cam[1]) / dt;
  if (cv > worstCam.v) worstCam = { v: cv, ph: b.ph };
  if (a.ph !== b.ph) continue;
  for (const x of b.strands) { const y = a.strands.find((z) => z.id === x.id);
    if (!y || x.b[2] - x.b[0] < 2 || y.b[2] - y.b[0] < 2) continue;
    const w = (s, q) => [(q.b[0] - s.cv[0] - s.cam[0]) / s.cam[2], (q.b[1] - s.cv[1] - s.cam[1]) / s.cam[2]];
    const [ax, ay] = w(a, y), [bx, by] = w(b, x);
    const raw = Math.hypot(bx - ax, by - ay);
    /* per 16.7ms frame: a dropped frame in a busy headless VM moves
       a case further without anything teleporting (measured 266px
       in one 50ms frame at ordinary transition speed); the raw
       worst is still printed */
    const v = raw * 16.7 / dt;
    if (v > worstJump.v) worstJump = { v, raw, ph: b.ph, id: x.id, dt }; }
}
check("no layout teleport (<=180px per 16.7ms frame)",
  worstJump.v <= 180, `${worstJump.v.toFixed(1)}px/frame worst, raw ${worstJump.raw?.toFixed(1)}px/${worstJump.dt}ms (${worstJump.ph} ${worstJump.id || ""})`);
check("camera never cuts (<=6px/ms, stability definition)", worstCam.v <= 6,
  `${worstCam.v.toFixed(2)}px/ms worst (${worstCam.ph})`);

/* measured timing, from the marks and frames themselves */
const timing = {};
for (const ph of ["focus", "unfocus", "focus-gap", "trace", "tokens", "home", "step"]) {
  const ss = samples.filter((s) => s.ph === ph), t0 = marks[ph];
  if (!ss.length || t0 == null) continue;
  const first = ss[0];
  const settled = ss.at(-1);
  let layoutDone = null, camDone = null, cardDone = null;
  for (const s of ss) {
    const drift = Math.max(...s.strands.map((x, i) => {
      const w = (q, z) => (z.b[1] - q.cv[1] - q.cam[1]) / q.cam[2];
      return Math.abs(w(s, x) - w(settled, settled.strands[i])); }));
    if (layoutDone === null && drift <= 1.5 && s.t > t0 + 30) layoutDone = s.t - t0;
    if (camDone === null && Math.abs(s.cam[1] - settled.cam[1]) <= 1.5
      && Math.abs(s.cam[0] - settled.cam[0]) <= 1.5 && s.t > t0 + 30) camDone = s.t - t0;
    if (cardDone === null && s.selO !== null && s.selO >= .99 && s.t > t0 + 30) cardDone = s.t - t0;
  }
  timing[ph] = { firstFrameMs: Math.round(first.t - t0),
    travellingInFirstFrame: first.cls.includes("travelling"),
    layoutSettledMs: layoutDone && Math.round(layoutDone),
    cameraSettledMs: camDone && Math.round(camDone),
    evidenceFullMs: cardDone && Math.round(cardDone) };
}
console.log("  timing " + JSON.stringify(timing));
check("first visual response inside 100ms of the click, every measured action",
  Object.values(timing).every((x) => x.firstFrameMs < 100),
  Object.entries(timing).map(([k, v]) => `${k}=${v.firstFrameMs}ms`).join(" "));
check("every phase sampled during motion", phases.length >= 20 && samples.length > 500,
  `${samples.length} frames, ${phases.length} phases`);
process.exit(finish());
