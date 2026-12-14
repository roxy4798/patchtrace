#!/usr/bin/env node
/* Adaptive mobile/tablet suite, one efficient pass. Local recorded
   server only, no Gemini, no network: every required viewport for
   overflow/overlap, touch interactions at 390, landscape, reduced
   motion, graph zoom/pan, bottom sheets, the live form (opened,
   never submitted), and state carried across the breakpoint.
   Also writes the review screenshots.
     flock /tmp/patchtrace-chromium.lock node tests/mobile.mjs */
import path from "node:path";
import { ROOT, startServer, launchBrowser, makeChecker } from "./browser-harness.mjs";
const { check, finish } = makeChecker();
const server = await startServer();
const browser = await launchBrowser();
const shot = async (page, n, full = false) => {
  /* a fixed bottom nav stitches into the middle of a full-page shot;
     park it at the document's end, where the padding already is */
  if (full) await page.evaluate(() => { const nav = document.querySelector(".m-nav");
    if (nav) { document.body.style.position = "relative"; nav.style.position = "absolute"; } });
  await page.screenshot({ path: path.join(ROOT, "screenshots", n), fullPage: full });
  if (full) await page.evaluate(() => { const nav = document.querySelector(".m-nav");
    if (nav) nav.style.position = ""; document.body.style.position = ""; });
};

/* horizontal overflow + visible text-on-text overlap inside the
   mobile layout (flow content; fixed nav/header checked separately) */
const probe = (page) => page.evaluate(() => {
  const de = document.documentElement;
  const els = [...document.querySelectorAll(
    "#mMain h1,#mMain h2,#mMain p,#mMain .m-name,#mMain .flag,#mMain .m-sock small," +
    "#mMain .m-station-k,#mMain .m-station-big,#mMain .m-kv b,#mMain .m-case-meta>span")]
    .map((e) => ({ e, r: e.getBoundingClientRect(), t: e.innerText?.trim().slice(0, 28) }))
    .filter((x) => x.r.width > 2 && x.r.height > 2 && x.t);
  const bad = [];
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w > 2 && h > 2 && w * h > 24) bad.push(`${a.t} × ${b.t} ${Math.round(w * h)}px2`);
  }
  const off = els.filter((x) => x.r.left < -1 || x.r.right > innerWidth + 1)
    .map((x) => x.t);
  return { overflow: Math.max(de.scrollWidth, document.body.scrollWidth) - innerWidth,
    bad: bad.slice(0, 4), off: off.slice(0, 4) };
});

try {
  /* ---- every required viewport ---- */
  for (const [w, h] of [[320,700],[360,800],[375,812],[390,844],[430,932],
                        [768,1024],[1024,768],[1440,900],[1920,1080]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h },
      hasTouch: w <= 1024, isMobile: w <= 430, locale: "en-US", timezoneId: "Asia/Jakarta" });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(e.message));
    await page.goto(server.base, { waitUntil: "networkidle" });
    await page.waitForTimeout(350);
    if (w >= 1280) {
      check(`${w}: approved desktop, mobile layer empty`, await page.evaluate(() =>
        getComputedStyle(document.querySelector("#stage")).display !== "none"
        && document.querySelector("#mobileApp").innerHTML === ""
        && document.querySelectorAll(".strand").length === 8) && !errs.length, errs.join(";"));
      if (w === 1920) { await page.waitForTimeout(900); await shot(page, "desktop-1920-proof.png"); }
    } else {
      const p = await probe(page);
      check(`${w}: adaptive, all cases, no overflow/overlap`, await page.evaluate(() =>
        getComputedStyle(document.querySelector("#stage")).display === "none"
        && document.querySelectorAll(".m-case").length === window.__forensics.run().deps.length
        && document.querySelector(".m-nav").getBoundingClientRect().bottom <= innerHeight + 1)
        && p.overflow <= 0 && !p.bad.length && !p.off.length && !errs.length,
        JSON.stringify({ ...p, errs }));
      if (w === 768) await shot(page, "tablet-768.png", true);
      if (w === 390) await shot(page, "mobile-390-overview.png", true);
    }
    await ctx.close();
  }

  /* ---- touch interactions at 390 ---- */
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true, locale: "en-US", timezoneId: "Asia/Jakarta" });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(server.base, { waitUntil: "networkidle" });
  await page.waitForTimeout(350);
  const tap = async (s) => { s = "#mobileApp " + s;
    await page.locator(s).first().scrollIntoViewIfNeeded();
    await page.locator(s).first().tap(); await page.waitForTimeout(320); };
  check("honest overview: recorded, unknown not safe, gaps dashed",
    (await page.locator("#mMain").innerText()).includes("RECORDED · NOT A NEW RUN")
    && (await page.locator("#mMain").innerText()).includes("unknown, not safe")
    && await page.locator(".m-sock.unchecked").count() === 5);
  check("touch targets >=44px (nav, tools, cases)", await page.evaluate(() =>
    [...document.querySelectorAll(".m-nav button,.m-tools,.m-case,.m-btn")]
      .every((e) => e.getBoundingClientRect().height >= 44)));
  await tap('[data-case="Werkzeug"]');
  check("tap case: vertical lineage, 4 stations, advisories open", await page.evaluate(() =>
    window.__forensics.state.focus === "Werkzeug"
    && document.querySelectorAll(".m-station").length === 4
    && document.querySelector(".m-station.open .m-station-k").innerText.includes("ADVISORIES")));
  await tap('[data-step="3"]');
  check("station expands: model claim, shared step", await page.evaluate(() =>
    window.__forensics.state.step === 3
    && document.querySelector(".m-station.open").innerText.includes("MODEL CLAIM")));
  await tap('[data-step="2"]');
  let p = await probe(page);
  check("investigation clean", p.overflow <= 0 && !p.bad.length && !p.off.length, JSON.stringify(p));
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(150);
  await shot(page, "mobile-390-investigation.png", true);
  await tap('[data-m="details"]');
  check("details bottom sheet: lens, ids, plan check, trace id",
    /EVIDENCE LENS/.test(await page.locator(".m-sheet").innerText())
    && (await page.locator(".m-sheet").innerText()).includes("GHSA-")
    && (await page.locator(".m-sheet").innerText()).includes("Span positions were not saved"));
  await tap(".m-sheet-close");
  await tap('[data-nav="trace"]');
  check("trace: real roots, no span placed",
    (await page.locator("#mMain").innerText()).includes("One trace held two runs")
    && (await page.locator("#mMain").innerText()).includes("no span is placed here"));
  await tap('[data-trace="v1"]');
  check("trace root inspection", (await page.locator("#mMain").innerText()).includes("7.641021013s"));
  p = await probe(page);
  check("trace clean", p.overflow <= 0 && !p.bad.length && !p.off.length, JSON.stringify(p));
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(150);
  await shot(page, "mobile-390-trace.png", true);
  await tap('[data-nav="diff"]');
  await tap('[data-dstep="3"]');
  check("tokens: one pair, step inspection, confounds",
    (await page.locator("#mMain").innerText()).includes("WHY THIS IS NOT A BENCHMARK")
    && await page.evaluate(() => window.__forensics.state.diffStep === 3));
  p = await probe(page);
  check("tokens clean", p.overflow <= 0 && !p.bad.length && !p.off.length, JSON.stringify(p));
  await tap('[data-nav="investigate"]');
  /* tools: filter, search, density, replay */
  await tap(".m-tools");
  await tap('[data-query="unchecked"]');
  check("query never checked filters to the gaps",
    await page.locator(".m-case").count() === 5);
  await tap('[data-query="all"]');
  await page.locator("#mSearch").fill("flask");
  await page.waitForTimeout(250);
  check("search narrows cases, sheet keeps focus", await page.evaluate(() =>
    document.querySelectorAll(".m-case").length === 3
    && document.activeElement.id === "mSearch"));
  await page.locator("#mSearch").fill("");
  await tap('[data-zoom="detail"]');
  check("detail density adds call facts", await page.locator(".m-case-facts").count() > 0);
  await tap('[data-zoom="evidence"]');
  await tap('[data-m="replay"]');
  await tap('[data-m="rnext"]');
  check("replay logical order steps", await page.evaluate(() =>
    window.__forensics.state.replay === 1
    && document.querySelector(".m-replay").innerText.includes("NOT A TIMELINE")));
  await tap('[data-m="rexit"]');
  /* graph: fullscreen, zoom, pan, tap strand */
  await tap('[data-m="graph"]');
  const k0 = await page.evaluate(() => window.__mobile.graph.k);
  await tap('[data-m="gin"]');
  check("graph zoom in", await page.evaluate((k) => window.__mobile.graph.k > k, k0));
  await page.evaluate(() => {   // one-finger pan through the real pointer handlers
    const v = document.querySelector("#mGraphView");
    const ev = (t, x, y) => v.dispatchEvent(new PointerEvent(t,
      { pointerId: 7, clientX: x, clientY: y, bubbles: true }));
    v.setPointerCapture = () => {};
    ev("pointerdown", 200, 400); ev("pointermove", 150, 360); ev("pointerup", 150, 360);
  });
  check("graph pan moves the world", await page.evaluate(() =>
    document.querySelector("#mGraphWorld").style.transform.includes("translate")));
  await tap('[data-m="gfit"]');
  await tap('[data-m="gclose"]');
  /* presentation */
  await tap(".m-tools"); await tap('[data-m="present"]');
  await tap('[data-m="pnext"]');
  check("presentation stages on mobile, nav fully on screen",
    (await page.locator(".m-present").innerText()).includes("02")
    && await page.evaluate(() => [...document.querySelectorAll(".m-present nav button")]
      .every((b) => { const r = b.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })));
  await tap('[data-m="pclose"]');
  /* live form opened, never submitted; live empty borrows nothing */
  await tap('.m-nav [data-m="live"]');
  check("live form reachable, fields present", await page.evaluate(() =>
    !document.querySelector("#liveSheet").hidden
    && !!document.querySelector("#fRepo") && !!document.querySelector("#runSubmit")));
  await page.locator("#liveClose").tap(); await page.waitForTimeout(200);
  await tap(".m-tools"); await tap('[data-run="live"]');
  await page.waitForTimeout(400);
  check("live empty: no recorded cases borrowed", await page.evaluate(() =>
    document.querySelectorAll(".m-case").length === 0
    && document.querySelector("#mMain").innerText.includes("No live run yet")));
  await tap('[data-m="recorded"]');
  /* orientation */
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(350);
  p = await probe(page);
  check("landscape 844 clean", p.overflow <= 0 && !p.bad.length, JSON.stringify(p));
  /* cross-device state: case + station survive the breakpoint */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await tap('[data-case="gunicorn"]');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(700);
  check("mobile case -> desktop keeps focus", await page.evaluate(() =>
    window.__forensics.state.focus === "gunicorn"
    && getComputedStyle(document.querySelector("#stage")).display !== "none"
    && document.querySelector("#mobileApp").innerHTML === ""));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  check("desktop -> mobile keeps the same case", await page.evaluate(() =>
    window.__forensics.state.focus === "gunicorn"
    && document.querySelector(".m-inv-head h1").innerText.includes("gunicorn")
    && document.querySelector("#mMain").innerText.includes("unknown")));
  await tap('[data-nav="trace"]');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(600);
  check("mode survives crossing", await page.evaluate(() =>
    window.__forensics.state.mode === "trace"));
  check("no page errors through interactions", !errs.length, errs.join(";"));
  await ctx.close();

  /* ---- reduced motion ---- */
  const rctx = await browser.newContext({ viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  const rp = await rctx.newPage();
  await rp.goto(server.base, { waitUntil: "networkidle" });
  await rp.waitForTimeout(300);
  check("reduced motion: no mobile animation", await rp.evaluate(() =>
    getComputedStyle(document.querySelector("#mMain")).animationName === "none"
    || parseFloat(getComputedStyle(document.querySelector("#mMain")).animationDuration) < 0.001));
  await rctx.close();
} finally { await browser.close(); server.child.kill(); }
process.exit(finish());
