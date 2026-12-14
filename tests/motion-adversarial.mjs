#!/usr/bin/env node
/* Adversarial review regressions, 14 Dec 2026. Two bugs the RC review
   measured in the real browser, plus the interruptions around them:
   1. Leaving the unchecked case, the travelling ghost lifted at
      480ms while the layout clock ran 580ms, so Flask-RESTful faded
      back past .35 while still crossing gunicorn (295px2 at 531ms).
   2. Motion off clicked mid-flight did not stop the camera
      (-159px to -551px after the click) and left the ghost up.
   Also: Escape mid-transition, resize mid-focus, 35ms rapid clicks.
   Usage: flock /tmp/patchtrace-chromium.lock node tests/motion-adversarial.mjs */
import { startServer, launchBrowser, makeChecker } from "./browser-harness.mjs";

const server = await startServer();
const browser = await launchBrowser();
const { check, finish } = makeChecker();
try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 },
    locale: "en-US", timezoneId: "Asia/Jakarta" });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(server.base, { waitUntil: "commit" });
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    window.__ph = "idle"; window.__s = []; window.__t0 = 0;
    const eff = (e) => { let o = 1;
      for (let n = e; n && n !== document.body; n = n.parentElement) {
        const s = getComputedStyle(n);
        if (s.display === "none" || s.visibility === "hidden") return 0;
        o *= +s.opacity; } return o; };
    window.__eff = eff;
    const tick = (t) => { requestAnimationFrame(tick);
      if (window.__ph === "idle" || !document.querySelector("#world")) return;
      window.__s.push({ ph: window.__ph, dt: Math.round(t - window.__t0),
        names: [...document.querySelectorAll(".strand .nm")].map((e) => {
          const b = e.getBoundingClientRect();
          return { id: e.closest(".strand").dataset.case, o: +eff(e).toFixed(3),
            b: [b.left, b.top, b.right, b.bottom].map(Math.round) }; }) }); };
    requestAnimationFrame(tick);
    window.__mark = (ph, sel) => { window.__ph = ph; window.__t0 = performance.now();
      if (sel) document.querySelector(sel)?.click(); };
  });
  const act = async (ph, sel, wait) => {
    await page.evaluate(([p, s]) => window.__mark(p, s), [ph, sel]);
    await page.waitForTimeout(wait); };

  /* Evidence must arrive on its clock even with no test sampler
     flushing styles: phase stays idle, so nothing reads the page
     between the click and the check. Born-full evidence (opacity 1
     at 180ms) means the wire travels through it. */
  await page.evaluate(() => { window.__clickT = performance.now();
    document.querySelector('[data-case="Werkzeug"]').click(); });
  await page.waitForTimeout(180);
  const early = await page.evaluate(() => ({
    dt: Math.round(performance.now() - window.__clickT),
    selO: window.__eff(document.querySelector(".card.sel")),
    wireO: window.__eff(document.querySelector('[data-case="Werkzeug"] .wire')) }));
  await page.waitForTimeout(800);
  const settledO = await page.evaluate(() =>
    window.__eff(document.querySelector(".card.sel")));
  check("evidence arrives on its clock without a sampler, wire full meanwhile",
    early.selO < .35 && early.wireO === 1 && settledO === 1,
    `at ${early.dt}ms selO ${early.selO} wireO ${early.wireO}, settled ${settledO}`);
  await act("back0", "#backBtn", 1000);

  for (let i = 0; i < 3; i++) {
    await act("gap-in-" + i, '[data-case="gunicorn"]', 1000);
    await act("gap-out-" + i, "#backBtn", 1100);
  }
  const samples = await page.evaluate(() => window.__s);
  const inter = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
    * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const clashes = [];
  let ghostWorst = 0;
  for (const s of samples) {
    const ts = s.names.filter((x) => x.o > .35 && x.b[2] > 0 && x.b[3] > 0);
    for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++)
      if (inter(ts[i].b, ts[j].b) > 24)
        clashes.push(`${s.ph}@${s.dt}ms ${ts[i].id} x ${ts[j].id}`);
    if (s.ph.startsWith("gap-out") && s.dt >= 150 && s.dt < 570)
      ghostWorst = Math.max(ghostWorst,
        s.names.find((x) => x.id === "Flask-RESTful")?.o ?? 0);
  }
  check("no case name prints through another, 3 unchecked in/out cycles",
    !clashes.length, clashes.slice(0, 4).join("; ") || `${samples.length} frames, 0 clashes`);
  check("context stays ghosted until the layout clock ends",
    ghostWorst <= .35, `Flask-RESTful worst opacity 150-570ms: ${ghostWorst}`);

  /* Motion off mid Trace flight: camera lands, then does not move */
  await act("trace", '[data-mode="trace"]', 200);
  await page.evaluate(() => document.querySelector("#motionBtn").click());
  await page.waitForTimeout(120);
  const landed = await page.evaluate(() => ({ cam: { ...window.__forensics.cam },
    cls: document.querySelector("#canvas").className }));
  await page.waitForTimeout(600);
  const later = await page.evaluate(() => ({ ...window.__forensics.cam }));
  check("Motion off mid-flight lands the camera at once and it stays",
    JSON.stringify(landed.cam) === JSON.stringify(later) && landed.cam.y < -1000
      && !landed.cls.includes("travelling"),
    `cam y ${landed.cam.y} -> ${later.y}, cls "${landed.cls}"`);

  /* Motion off mid-focus: no ghost left standing */
  await page.evaluate(() => { document.querySelector("#motionBtn").click();
    document.querySelector('[data-mode="investigate"]').click(); });
  await page.waitForTimeout(1300);
  await act("focus", '[data-case="Werkzeug"]', 150);
  await page.evaluate(() => document.querySelector("#motionBtn").click());
  await page.waitForTimeout(80);
  const offMid = await page.evaluate(() => ({
    cls: document.querySelector("#canvas").className,
    selO: window.__eff(document.querySelector(".card.sel")),
    ctxO: window.__eff(document.querySelector('[data-case="Flask"] .nm')) }));
  check("Motion off mid-focus: settled, evidence full, no ghost",
    !offMid.cls.includes("travelling") && offMid.selO === 1 && offMid.ctxO > .35,
    JSON.stringify(offMid));
  await page.evaluate(() => document.querySelector("#motionBtn").click());
  await act("back", "#backBtn", 1000);

  /* Escape mid-transition, resize mid-focus, rapid clicks */
  await act("esc-in", '[data-case="Werkzeug"]', 150);
  await page.keyboard.press("Escape"); await page.waitForTimeout(1200);
  const esc = await page.evaluate(() => ({ focus: window.__forensics.state.focus,
    cards: document.querySelector("#cards").children.length,
    cls: document.querySelector("#canvas").className }));
  check("Escape mid-transition ends in a clean overview",
    esc.focus === null && esc.cards === 0 && !esc.cls.includes("travelling"),
    JSON.stringify(esc));

  await act("resize-in", '[data-case="Werkzeug"]', 150);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(900);
  const rz = await page.evaluate(() => ({ focus: window.__forensics.state.focus,
    selO: window.__eff(document.querySelector(".card.sel")),
    cls: document.querySelector("#canvas").className }));
  check("resize mid-focus lands focused with evidence full",
    rz.focus === "Werkzeug" && rz.selO === 1 && !rz.cls.includes("travelling"),
    JSON.stringify(rz));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(300);
  await act("back2", "#backBtn", 1000);

  for (const sel of ['[data-case="Werkzeug"]', '[data-case="Flask"]', '[data-mode="trace"]',
      '[data-mode="diff"]', '[data-mode="investigate"]', '[data-case="gunicorn"]',
      "#backBtn", '[data-case="click"]', '[data-case="Werkzeug"]']) {
    await page.evaluate((s) => document.querySelector(s)?.click(), sel);
    await page.waitForTimeout(35);
  }
  await page.waitForTimeout(1500);
  const rapid = await page.evaluate(() => ({ focus: window.__forensics.state.focus,
    mode: window.__forensics.state.mode,
    selO: document.querySelector(".card.sel") ? window.__eff(document.querySelector(".card.sel")) : null,
    cls: document.querySelector("#canvas").className,
    cam: { ...window.__forensics.cam } }));
  check("35ms rapid clicks end in the last clicked state, nothing stuck",
    rapid.focus === "Werkzeug" && rapid.mode === "investigate" && rapid.selO === 1
      && !rapid.cls.includes("travelling") && rapid.cam.x === 0 && rapid.cam.y === 0,
    JSON.stringify(rapid));
  check("no page errors", !errs.length, errs.slice(0, 3).join("; ") || "none");
  await ctx.close();
} finally { await browser.close(); server.child.kill(); }
process.exit(finish());
