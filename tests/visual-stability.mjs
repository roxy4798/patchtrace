#!/usr/bin/env node
/* Visual stability DURING motion, not after it. A requestAnimationFrame
   sampler is installed before any page script runs, so the very first
   painted frame of the canvas is in the data, and it keeps sampling
   through focus, evidence steps, Overview/Trace/Tokens flights,
   presentation stages and a 1920<->1440 resize.
   Measured, per sampled frame:
   - text/text overlap between clearly visible texts (effective
     opacity > .35, so a deliberate crossfade midpoint is not a clash,
     a pile-up is): case names, pin values, group and station labels,
     both heads, evidence field labels and values, the sheaf fact;
   - wire/text overlap: a case wire may run under its own sockets,
     never through another case's name or a head;
   - flicker: a case that is on screen may not vanish and return
     inside one phase;
   - layout jumps: a case's world position may only move at transition
     speed, never teleport (resize is the one phase where the frame
     itself changes size, so there the check is that the new layout is
     already correct in the first frame after the resize, not animated
     in from the old one);
   - camera continuity: pan speed stays inside what the eased flights
     can produce; a cut would show up as a spike.
   Usage: flock /tmp/patchtrace-chromium.lock node tests/visual-stability.mjs [root]
   The optional root runs the identical test against another copy
   (the read-only foundation), serving it without touching it. */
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
  window.__phase = "load"; window.__samples = [];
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
  const tick = (t) => {
    requestAnimationFrame(tick);
    if (!document.querySelector(".strand")) return;
    const texts = [], wires = [], strands = [];
    grab(texts, ".strand .nm", (e) => "nm:" + e.closest(".strand").dataset.case);
    grab(texts, ".strand .pin .val", (e) => "val:" + e.closest(".strand").dataset.case + ":" + e.closest(".pin").dataset.pin);
    grab(texts, ".group .g-label", (e, i) => "group" + i);
    grab(texts, ".station-head h2", (e) => "st:" + e.closest(".station-head").dataset.st);
    grab(texts, "#canvasHead h1", () => "head-h1");
    grab(texts, "#canvasHead .head-find p", () => "head-find");
    grab(texts, "#canvasHead .head-source", () => "head-source");
    grab(texts, ".focus-head.on h1", () => "focus-h1");
    grab(texts, ".focus-head.on .sub", () => "focus-sub");
    grab(texts, ".card .k", (e) => "cardk" + e.closest(".card").dataset.step);
    grab(texts, ".card .big", (e) => "cardbig" + e.closest(".card").dataset.step);
    grab(texts, ".bundle-fact strong", () => "bundle");
    grab(wires, ".strand .wire", (e) => e.closest(".strand").dataset.case);
    /* the SVG box spans the row; the drawn line runs 24%..83% of it */
    wires.forEach((w) => { const wd = w.b[2] - w.b[0];
      w.b = [w.b[0] + wd * .24, w.b[1], w.b[0] + wd * .83, w.b[3]]; });
    document.querySelectorAll(".strand").forEach((e) =>
      strands.push({ id: e.dataset.case, b: box(e), o: Math.round(eff(e) * 100) / 100,
        ctx: e.classList.contains("context") }));
    const w = document.querySelector("#world");
    const m = w ? new DOMMatrixReadOnly(getComputedStyle(w).transform) : new DOMMatrixReadOnly();
    const c = document.querySelector("#canvas").getBoundingClientRect();
    window.__samples.push({ t: Math.round(t), ph: window.__phase, texts, wires, strands,
      cam: [m.e, m.f, m.a], cv: [c.left, c.top, c.width, c.height], vp: [innerWidth, innerHeight] });
  };
  requestAnimationFrame(tick);
};

const browser = await launchBrowser();
let samples;
try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 },
    locale: "en-US", timezoneId: "Asia/Jakarta" });
  const page = await ctx.newPage();
  await page.addInitScript(sampler);
  const phase = async (name, fn, wait) => {
    await page.evaluate((n) => { window.__phase = n; }, name);
    if (fn) await fn();
    await page.waitForTimeout(wait);
  };
  await page.goto(base, { waitUntil: "commit" });
  await page.waitForTimeout(1700);                                  // load, from frame one
  await phase("focus", () => page.locator('[data-case="Werkzeug"]').click(), 1500);
  await phase("step", () => page.locator("#stepNext").click(), 1300);
  await phase("step-back", () => page.locator('[data-step="0"]').click(), 1300);
  await phase("unfocus", () => page.locator("#backBtn").click(), 1400);
  await phase("gap-open", () => page.locator("#gapOpenBtn").click(), 1200);
  await phase("gap-close", () => page.locator("#gapOpenBtn").click(), 1200);
  await phase("trace", () => page.locator('[data-mode="trace"]').click(), 1600);
  await phase("tokens", () => page.locator('[data-mode="diff"]').click(), 1600);
  await phase("home", () => page.locator('[data-mode="investigate"]').click(), 1600);
  await phase("present-0", () => page.locator("#presentBtn").click(), 1700);
  for (let i = 1; i <= 5; i++)
    await phase("present-" + i, () => page.locator("#prNext").click(), 1800);
  await phase("present-exit", () => page.keyboard.press("Escape"), 1500);
  await phase("resize-1440", () => page.setViewportSize({ width: 1440, height: 900 }), 1100);
  await phase("resize-1920", () => page.setViewportSize({ width: 1920, height: 1080 }), 1100);
  samples = await page.evaluate(() => window.__samples);
  await ctx.close();
} finally { await browser.close(); child.kill(); }

/* ---------- analysis ---------- */
const { check, finish } = makeChecker();
const phases = [...new Set(samples.map((s) => s.ph))];
console.log(`root ${root}\n${samples.length} frames sampled, phases: ${phases.join(" ")}`);
const inter = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
  * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const onScreen = (s, b) => b[2] > 0 && b[3] > 0 && b[0] < s.vp[0] && b[1] < s.vp[1];
/* intended neighbours: a field label sits above its own value in flow;
   everything else sampled is placed to never share pixels */
const textClashes = {}, wireClashes = {};
for (const s of samples) {
  const ts = s.texts.filter((x) => x.o > .35 && onScreen(s, x.b));
  for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
    const a = inter(ts[i].b, ts[j].b);
    if (a > 24) { const k = `${s.ph} ${ts[i].id} x ${ts[j].id}`;
      if (!textClashes[k] || a > textClashes[k].a) textClashes[k] = { a: Math.round(a), t: s.t }; }
  }
  for (const w of s.wires.filter((x) => x.o > .35 && onScreen(s, x.b)))
    for (const x of ts) {
      if (x.id.endsWith(":" + w.id) || x.id.startsWith("val:" + w.id + ":")
        || x.id.startsWith("st:") || x.id.startsWith("group") || x.id === "bundle") continue;
      const a = inter(w.b, x.b);
      if (a > 24) { const k = `${s.ph} wire:${w.id} x ${x.id}`;
        if (!wireClashes[k] || a > wireClashes[k].a) wireClashes[k] = { a: Math.round(a), t: s.t }; }
    }
}
const show = (o) => Object.entries(o).sort((a, b) => b[1].a - a[1].a).slice(0, 14)
  .map(([k, v]) => `${k} ${v.a}px2@t${v.t}`).join("; ");
check("first painted frame already has the finished layout (no pile at the top)", (() => {
  const s = samples[0], ys = s.strands.map((x) => x.b[1]);
  const settled = samples.filter((x) => x.ph === "load").at(-1);
  const drift = Math.max(...s.strands.map((x, i) => Math.abs(x.b[1] - settled.strands[i].b[1])));
  console.log(`  frame1 t=${s.t} strand tops ${ys.map(Math.round).join(",")} max drift to settled ${drift.toFixed(1)}px`);
  return drift <= 2;
})());
check("no visible text/text overlap in any sampled frame", !Object.keys(textClashes).length,
  show(textClashes) || "0 clashes");
check("no wire runs through another case or a head", !Object.keys(wireClashes).length,
  show(wireClashes) || "0 clashes");

/* flicker: within a phase a case may leave or arrive, not blink */
const blinks = [];
for (const ph of phases) {
  const ss = samples.filter((s) => s.ph === ph);
  for (const id of ss[0].strands.map((x) => x.id)) {
    let flips = 0, prev = null;
    for (const s of ss) { const x = s.strands.find((y) => y.id === id);
      const vis = x && x.o > .08 && onScreen(s, x.b);
      if (prev !== null && vis !== prev) flips++;
      prev = vis; }
    if (flips > 2) blinks.push(`${ph}:${id} x${flips}`);
  }
}
check("no case flickers (vanish-and-return) inside a phase", !blinks.length, blinks.join("; ") || "none");

/* jumps and camera: speeds in px/ms between consecutive frames */
let worstJump = { v: 0 }, worstCam = { v: 0 }, resizeDrift = {};
for (let i = 1; i < samples.length; i++) {
  const a = samples[i - 1], b = samples[i], dt = Math.max(b.t - a.t, 1);
  if (b.ph.startsWith("resize")) continue;      // the frame itself changed; checked below
  const cv = Math.hypot(b.cam[0] - a.cam[0], b.cam[1] - a.cam[1]) / dt;
  if (cv > worstCam.v) worstCam = { v: cv, ph: b.ph, t: b.t };
  if (a.ph !== b.ph) continue;
  for (const x of b.strands) { const y = a.strands.find((z) => z.id === x.id);
    /* a case hidden by presentation has no box; that is not a teleport */
    if (!y || x.b[2]-x.b[0] < 2 || y.b[2]-y.b[0] < 2) continue;
    /* world position: undo camera and canvas offset, so a flight is not a jump */
    const w = (s, q) => [(q.b[0] - s.cv[0] - s.cam[0]) / s.cam[2], (q.b[1] - s.cv[1] - s.cam[1]) / s.cam[2]];
    const [ax, ay] = w(a, y), [bx, by] = w(b, x);
    const v = Math.hypot(bx - ax, by - ay);   /* px in ONE frame: a cut, not a speed */
    if (v > worstJump.v) worstJump = { v, ph: b.ph, id: x.id, t: b.t, dt }; }
}
for (const ph of ["resize-1440", "resize-1920"]) {
  const ss = samples.filter((s) => s.ph === ph);
  const first = ss.find((s) => s.vp[0] === (ph.endsWith("1440") ? 1440 : 1920)), last = ss.at(-1);
  resizeDrift[ph] = first ? Math.max(...first.strands.map((x, i) =>
    Math.abs(x.b[1] - last.strands[i].b[1]))) : 999;
}
console.log(`  worst one-frame case move ${worstJump.v.toFixed(1)}px/${worstJump.dt}ms (${worstJump.ph} ${worstJump.id || ""}),`
  + ` worst camera ${worstCam.v.toFixed(2)}px/ms (${worstCam.ph}),`
  + ` resize first-frame drift ${Object.entries(resizeDrift).map(([k, v]) => k + " " + v.toFixed(1) + "px").join(", ")}`);
check("no layout teleport: no case jumps more than a transition frame", worstJump.v <= 180,
  `${worstJump.v.toFixed(1)}px in one frame worst`);
check("camera never cuts: pan speed inside the eased flights", worstCam.v <= 6,
  `${worstCam.v.toFixed(2)}px/ms worst`);
check("resize lands correct in its first frame, not animated from the old size",
  Object.values(resizeDrift).every((v) => v <= 2),
  Object.entries(resizeDrift).map(([k, v]) => `${k} ${v.toFixed(1)}px`).join(", "));
check("every phase was actually sampled during motion",
  phases.length >= 18 && samples.length > 500, `${samples.length} frames, ${phases.length} phases`);
process.exit(finish());
