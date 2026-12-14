#!/usr/bin/env node
/* Reviewer edges for visual-stability.mjs, same sampler idea and the
   same honesty limits (selected texts, opacity > .35 counts as
   clearly visible, > 24px2 counts as a clash). The main test walks
   each transition to completion; this one does what a person also
   does: cold loads again and again, 1440, keyboard only, rapid
   case/mode clicks 130ms apart (DOM clicks on the real handlers,
   because the targets are mid-flight), a resize in the middle of a
   focus crossing, a resize in the middle of a presentation stage,
   Motion off, and prefers-reduced-motion.
   Found here before the fixes: the sheaf fact printed through an
   evidence field on rapid clicks, a mid-crossing resize left case
   text blank for 417ms, a mid-stage resize drifted the camera 148px
   and faded the caption back from zero, and .01ms "motion off" still
   painted one frame of old positions with new visibility.
   Usage: flock /tmp/patchtrace-chromium.lock node tests/visual-stability-edges.mjs */
import { startServer, launchBrowser, makeChecker } from "./browser-harness.mjs";

const sampler = () => {
  window.__phase = "load"; window.__samples = [];
  const eff = (e) => { let o = 1;
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden") return 0;
      o *= +s.opacity; if (!o) return 0; } return o; };
  const box = (e) => { const b = e.getBoundingClientRect();
    return [b.left, b.top, b.right, b.bottom].map((x) => Math.round(x * 10) / 10); };
  const grab = (out, sel, name) => document.querySelectorAll(sel).forEach((e, i) => {
    const o = eff(e), b = box(e);
    if (o > .02 && b[2] - b[0] > 2 && b[3] - b[1] > 2)
      out.push({ id: name(e, i), b, o: Math.round(o * 100) / 100 }); });
  const tick = (t) => { requestAnimationFrame(tick);
    if (!document.querySelector(".strand")) return;
    const texts = [], strands = [];
    grab(texts, ".strand .nm", (e) => "nm:" + e.closest(".strand").dataset.case);
    grab(texts, ".strand .pin .val", (e) => "val:" + e.closest(".strand").dataset.case + ":" + e.closest(".pin").dataset.pin);
    grab(texts, ".group .g-label", (e, i) => "group" + i);
    grab(texts, ".station-head h2", (e) => "st:" + e.closest(".station-head").dataset.st);
    grab(texts, "#canvasHead h1", () => "head-h1");
    grab(texts, "#canvasHead .head-find p", () => "head-find");
    grab(texts, ".focus-head.on h1", () => "focus-h1");
    grab(texts, ".focus-head.on .sub", () => "focus-sub");
    grab(texts, ".card .k", (e) => "cardk" + e.closest(".card").dataset.step);
    grab(texts, ".card .big", (e) => "cardbig" + e.closest(".card").dataset.step);
    grab(texts, ".bundle-fact strong", () => "bundle");
    grab(texts, ".pr-caption h1", () => "pr-h1");
    document.querySelectorAll(".strand").forEach((e) =>
      strands.push({ id: e.dataset.case, b: box(e), o: Math.round(eff(e) * 100) / 100 }));
    const w = document.querySelector("#world");
    const m = w ? new DOMMatrixReadOnly(getComputedStyle(w).transform) : new DOMMatrixReadOnly();
    const cap = document.querySelector(".pr-caption");
    const caseEl = document.querySelector(".strand .case");
    window.__samples.push({ t: Math.round(t), ph: window.__phase, texts, strands,
      cam: [m.e, m.f, m.a], vp: [innerWidth, innerHeight],
      cls: document.querySelector("#canvas").className,
      capO: cap ? Math.round(eff(cap) * 100) / 100 : null,
      caseO: caseEl ? Math.round(eff(caseEl) * 100) / 100 : null }); };
  requestAnimationFrame(tick);
};
const inter = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
  * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
function clashes(samples) {
  const out = {};
  for (const s of samples) {
    const ts = s.texts.filter((x) => x.o > .35 && x.b[2] > 0 && x.b[3] > 0
      && x.b[0] < s.vp[0] && x.b[1] < s.vp[1]);
    for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
      const a = inter(ts[i].b, ts[j].b);
      if (a > 24) { const k = `${s.ph} ${ts[i].id} x ${ts[j].id}`;
        if (!out[k] || a > out[k]) out[k] = Math.round(a); } } }
  return out;
}
const { check, finish } = makeChecker();
const { base, child } = await startServer();
const browser = await launchBrowser();
try {
  for (const [w, h, n] of [[1920, 1080, 1], [1920, 1080, 2], [1920, 1080, 3], [1440, 900, 1]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const p = await ctx.newPage(); await p.addInitScript(sampler);
    await p.goto(base, { waitUntil: "commit" }); await p.waitForTimeout(1300);
    const s = await p.evaluate(() => window.__samples);
    const drift = Math.max(...s[0].strands.map((x, i) => Math.abs(x.b[1] - s.at(-1).strands[i].b[1])));
    check(`cold load ${w}x${h} #${n}: first frame final, visible, no clash`,
      drift <= 2 && s[0].caseO > .9 && !Object.keys(clashes(s)).length,
      `drift ${drift.toFixed(1)}px, case text opacity ${s[0].caseO}, ${s.length} frames`);
    await ctx.close();
  }
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage(); await page.addInitScript(sampler);
  const phase = async (name, fn, wait) => {
    await page.evaluate((n) => { window.__phase = n; }, name);
    if (fn) await fn(); await page.waitForTimeout(wait); };
  await page.goto(base, { waitUntil: "commit" }); await page.waitForTimeout(1100);
  let kb = null;
  for (let i = 0; i < 40 && !kb; i++) { await page.keyboard.press("Tab");
    kb = await page.evaluate(() => { const e = document.activeElement;
      return e?.classList?.contains("strand") ? { case: e.dataset.case,
        fv: e.matches(":focus-visible"),
        outline: getComputedStyle(e).outlineWidth + " " + getComputedStyle(e).outlineStyle } : null; }); }
  check("keyboard: a case is reachable and its focus is visible",
    kb && kb.fv && kb.outline === "2px solid", JSON.stringify(kb));
  await phase("rapid", async () => {
    for (const sel of ['[data-case="Werkzeug"]', '[data-case="Flask"]', '[data-mode="trace"]',
      '[data-mode="diff"]', '[data-mode="investigate"]', '[data-case="click"]', '[data-case="Werkzeug"]']) {
      await page.evaluate((s) => document.querySelector(s)?.click(), sel);
      await page.waitForTimeout(130); }
  }, 1600);
  const rapidState = await page.evaluate(() => ({ focus: window.__forensics.state.focus,
    mode: window.__forensics.state.mode, cls: document.querySelector("#canvas").className }));
  check("rapid clicks settle on the last case, nothing stuck in transit",
    rapidState.focus === "Werkzeug" && rapidState.mode === "investigate"
      && !rapidState.cls.includes("travelling"), JSON.stringify(rapidState));
  await phase("unfocus", () => page.keyboard.press("Escape"), 1300);
  await phase("resize-mid-focus", async () => {
    await page.evaluate(() => document.querySelector('[data-case="Werkzeug"]').click());
    await page.waitForTimeout(140);
    await page.setViewportSize({ width: 1440, height: 900 });
  }, 1300);
  await phase("back-1920", () => page.setViewportSize({ width: 1920, height: 1080 }), 700);
  await phase("unfocus2", () => page.keyboard.press("Escape"), 1200);
  await phase("present", () => page.locator("#presentBtn").click(), 1400);
  await phase("present-5", () => page.evaluate(() => window.__forensics.goPresent(5)), 1800);
  await phase("resize-present", () => page.setViewportSize({ width: 1440, height: 900 }), 1200);
  await phase("present-exit", () => page.keyboard.press("Escape"), 1500);
  await phase("resize-home", () => page.setViewportSize({ width: 1920, height: 1080 }), 600);
  await page.locator("#motionBtn").click();
  await phase("motion-off", () =>
    page.evaluate(() => document.querySelector('[data-case="Werkzeug"]').click()), 500);
  await phase("motion-off-exit", () => page.keyboard.press("Escape"), 400);
  const s = await page.evaluate(() => window.__samples);
  const all = clashes(s);
  check("no visible text/text overlap across rapid, resize, presentation, motion-off",
    !Object.keys(all).length, JSON.stringify(all) || "0 clashes");
  const mid = s.filter((x) => x.ph === "resize-mid-focus" && x.vp[0] === 1440);
  check("resize mid-crossing: rows placed and case text already back in frame one",
    mid.length > 5 && !mid[0].cls.includes("travelling") && mid[0].caseO > .35
      && mid.every((x) => x.caseO > .35),
    `first new frame cls "${mid[0]?.cls}" case text ${mid[0]?.caseO}`);
  const pr = s.filter((x) => x.ph === "resize-present" && x.vp[0] === 1440);
  const camDrift = pr.length ? Math.max(Math.abs(pr[0].cam[0] - pr.at(-1).cam[0]),
    Math.abs(pr[0].cam[1] - pr.at(-1).cam[1])) : 999;
  check("resize mid-presentation: camera placed in frame one, caption never fades",
    camDrift <= 2 && pr.every((x) => x.capO >= .99),
    `camera drift ${camDrift.toFixed(1)}px, caption first ${pr[0]?.capO}`);
  const mo = s.filter((x) => x.ph === "motion-off" && x.cls.includes("has-focus"));
  const moDrift = mo.length ? Math.max(...mo[0].strands.map((x, i) =>
    Math.abs(x.b[1] - mo.at(-1).strands[i].b[1]))) : 999;
  check("motion off: the first focused frame is already the final layout",
    moDrift <= 2 && mo.every((x) => !x.cls.includes("travelling")), `drift ${moDrift.toFixed(1)}px`);
  await ctx.close();

  const rctx = await browser.newContext({ viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce" });
  const rp = await rctx.newPage(); await rp.addInitScript(sampler);
  await rp.goto(base, { waitUntil: "commit" }); await rp.waitForTimeout(900);
  await rp.evaluate(() => { window.__phase = "rm-focus";
    document.querySelector('[data-case="Werkzeug"]').click(); });
  await rp.waitForTimeout(500);
  await rp.evaluate(() => { window.__phase = "rm-exit";
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
  await rp.waitForTimeout(400);
  await rp.evaluate(() => { window.__phase = "rm-trace";
    document.querySelector('[data-mode="trace"]').click(); });
  await rp.waitForTimeout(500);
  const rs = await rp.evaluate(() => window.__samples);
  const rf = rs.filter((x) => x.ph === "rm-focus");
  const rfDrift = rf.length ? Math.max(...rf[0].strands.map((x, i) =>
    Math.abs(x.b[1] - rf.at(-1).strands[i].b[1]))) : 999;
  const rt = rs.filter((x) => x.ph === "rm-trace");
  check("reduced motion: instant layout, instant camera, no clash",
    rfDrift <= 2 && rt.length > 3
      && Math.abs(rt[0].cam[1] - rt.at(-1).cam[1]) <= 2
      && !Object.keys(clashes(rs)).length,
    `focus drift ${rfDrift.toFixed(1)}px, clashes ${JSON.stringify(clashes(rs))}`);
  await rctx.close();
} finally { await browser.close(); child.kill(); }
process.exit(finish());
