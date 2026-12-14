#!/usr/bin/env node
/* Forensics Studio functional + honesty suite. Recorded local server,
   then the scripted live server (test-only stub model, no Gemini, no
   network). Replaces the foundation browser suites that were bound to
   the old layout; the Python backend suite is unchanged apart from the
   page title needle.
     flock /tmp/patchtrace-chromium.lock node tests/browser-forensics.mjs */
import { startServer, launchBrowser, makeChecker } from "./browser-harness.mjs";
const { check, finish } = makeChecker();
const browser = await launchBrowser();
let server = await startServer();
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(e.message));
const txt = (s) => page.locator(s).innerText();
try {
  await page.goto(server.base, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  check("8 strands, one per dependency", await page.locator(".strand").count() === 8);
  check("recorded pill, not a new run", (await txt("#runPill")).includes("NOT A NEW RUN"));
  check("5 OSV gaps drawn as gaps", await page.locator('.pin.gap[data-pin="advisories"]').count() === 5);
  check("2 advisory diamonds", await page.locator(".pin.found").count() === 2);
  check("no timeline claim", (await txt("#statusbar")).includes("logical stations, not time"));
  check("lens rings on by default", await page.evaluate(() =>
    document.querySelector("#canvas").classList.contains("lens-on")));
  // signature: one world, the sheaf, element identity kept for later checks
  await page.evaluate(() => { window.__ref = document.querySelector('[data-case="Werkzeug"]');
    window.__refPin = window.__ref.querySelector('[data-pin="advisories"]');
    window.__refStation = document.querySelector('.station-head[data-st="advisories"]'); });
  check("signature: 5 gaps are one sheaf, fact said once and clearly", await page.evaluate(() =>
    !window.__forensics.state.gapOpen
    && document.querySelectorAll(".strand.in-bundle").length === 5
    && document.querySelector("#gapBundle").innerText.includes("never checked")
    && document.querySelector("#gapBundle").innerText.includes("unknown, not safe")));
  await page.locator('[data-case="gunicorn"]').focus();
  check("signature: bundled case is keyboard-reachable", await page.evaluate(() =>
    document.activeElement?.dataset.case === "gunicorn"));
  await page.keyboard.press("Enter"); await page.waitForTimeout(1100);
  check("signature: bundled case focuses individually", await page.evaluate(() =>
    window.__forensics.state.focus === "gunicorn"));
  await page.keyboard.press("Escape"); await page.waitForTimeout(1000);
  await page.locator("#gapOpenBtn").click(); await page.waitForTimeout(1000);
  check("signature: sheaf opens to five full cases", await page.evaluate(() =>
    window.__forensics.state.gapOpen && document.querySelectorAll(".strand.in-bundle").length === 0
    && getComputedStyle(document.querySelector('[data-case="gunicorn"] .plate')).opacity === "1"));
  await page.locator("#gapOpenBtn").click(); await page.waitForTimeout(1000);
  check("signature: sheaf bundles again, same elements", await page.evaluate(() =>
    document.querySelectorAll(".strand.in-bundle").length === 5
    && document.querySelector('[data-case="Werkzeug"]') === window.__ref));
  check("effortless: tools hidden until asked, motion control visible", await page.evaluate(() =>
    getComputedStyle(document.querySelector("#contextbar")).display === "none"
    && !!document.querySelector("#motionBtn") && !!document.querySelector("#toolsBtn")));
  await page.locator("#toolsBtn").click(); await page.waitForTimeout(350);
  // visual query (through Tools now; same controls, disclosed on request)
  await page.locator('[data-query="unchecked"]').click(); await page.waitForTimeout(250);
  check("query unchecked mutes 3", await page.locator(".strand.muted").count() === 3);
  await page.locator('[data-query="all"]').click();
  // semantic zoom
  await page.locator('[data-zoom="map"]').click(); await page.waitForTimeout(700);
  check("map zoom hides captions", await page.evaluate(() =>
    getComputedStyle(document.querySelector(".pin .cap")).opacity === "0"));
  check("reviewer: map leaves no stray advisory ids", await page.evaluate(() =>
    [...document.querySelectorAll(".pin .more")].every((e) => getComputedStyle(e).display === "none")));
  await page.locator('[data-zoom="evidence"]').click(); await page.waitForTimeout(200);
  await page.waitForTimeout(900);
  // canvas pass: evidence-weighted groups, semantic detail, pan + fit
  check("3 evidence groups, 2 lead / 5 gap / 1 quiet",
    await page.locator(".group").count() === 3 && await page.locator(".strand.w-lead").count() === 2
    && await page.locator(".strand.w-gap").count() === 5 && await page.locator(".strand.w-quiet").count() === 1);
  check("lead rows taller than gap rows, weight is not risk", await page.evaluate(() =>
    document.querySelector(".strand.w-lead").getBoundingClientRect().height
      > document.querySelector(".strand.w-gap").getBoundingClientRect().height + 15
    && document.querySelector(".head-note").textContent.includes("not risk")));
  await page.locator('[data-zoom="detail"]').click(); await page.waitForTimeout(900);
  check("detail zoom reveals provenance, not just scale", await page.evaluate(() =>
    getComputedStyle(document.querySelector('.w-gap .pin .more')).display !== "none"
    && window.__forensics.cam.k > 1));
  check("reviewer: detail caption never prints over provenance", await page.evaluate(() =>
    [...document.querySelectorAll(".w-gap .pin,.w-quiet .pin")].every((pin) =>
      pin.querySelector(".cap").getBoundingClientRect().bottom
        <= pin.querySelector(".more").getBoundingClientRect().top + 1)));
  await page.locator("#camFit").click(); await page.waitForTimeout(800);
  check("reviewer: Fit in Detail shows the last case", await page.evaluate(() =>
    Math.max(...[...document.querySelectorAll(".strand")].map((e) => e.getBoundingClientRect().bottom))
      <= document.querySelector("#canvas").getBoundingClientRect().bottom));
  await page.locator('[data-zoom="evidence"]').click(); await page.waitForTimeout(900);
  check("reviewer: camera controls cover no case text", await page.evaluate(() => {
    const c = document.querySelector("#camCtl").getBoundingClientRect();
    return [...document.querySelectorAll(".strand .val,.strand .cap,.strand .nm")].every((e) => {
      const b = e.getBoundingClientRect();
      return Math.min(c.right, b.right) - Math.max(c.left, b.left) <= 3
        || Math.min(c.bottom, b.bottom) - Math.max(c.top, b.top) <= 3; }); }));
  await page.mouse.move(520, 720); await page.mouse.down();
  await page.mouse.move(590, 765, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200);
  check("drag pans the canvas without focusing a case", await page.evaluate(() =>
    Math.abs(window.__forensics.cam.x) > 30 && !window.__forensics.state.focus));
  await page.locator("#camFit").click(); await page.waitForTimeout(800);
  check("Fit returns the camera", await page.evaluate(() =>
    window.__forensics.cam.x === 0 && window.__forensics.cam.k === 1));
  // signature focus + dynamic layout + sync
  const before = await page.evaluate(() =>
    document.querySelector('[data-case="Werkzeug"]').getBoundingClientRect().y);
  await page.locator('[data-case="Werkzeug"]').click(); await page.waitForTimeout(1200);
  const after = await page.evaluate(() =>
    document.querySelector('[data-case="Werkzeug"]').getBoundingClientRect().y);
  check("focus re-lays-out the strand", Math.abs(before - after) > 60, `${before} -> ${after}`);
  check("7 cases compress to context", await page.locator(".strand.context").count() === 7);
  check("4 evidence fields on the case wire (was: cards; same selector, no card boxes)",
    await page.locator(".card").count() === 4 && await page.evaluate(() =>
      getComputedStyle(document.querySelector(".card")).borderTopWidth === "0px"
      && document.querySelectorAll("#drops .drop").length === 4));
  check("signature: focus kept the same strand, pin and station elements", await page.evaluate(() =>
    document.querySelector('[data-case="Werkzeug"]') === window.__ref
    && window.__ref.querySelector('[data-pin="advisories"]') === window.__refPin
    && document.querySelector('.station-head[data-st="advisories"]') === window.__refStation));
  const camBeforeDrag = await page.evaluate(() => ({ ...window.__forensics.cam }));
  await page.mouse.move(760, 175); await page.mouse.down();
  await page.mouse.move(460, 140, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(250);
  check("reviewer: focus cannot be panned away (camera unchanged, not zero: it leans in now)",
    await page.evaluate((b) => window.__forensics.cam.x === b.x && window.__forensics.cam.y === b.y
      && window.__forensics.cam.k === b.k && window.__forensics.state.focus === "Werkzeug", camBeforeDrag));
  check("effortless: dossier closed until asked", await page.evaluate(() =>
    !document.querySelector("#dossier").classList.contains("open")));
  await page.locator("#inspectorBtn").click(); await page.waitForTimeout(500);
  check("dossier sync: Werkzeug 14", (await txt("#dossier")).includes("14 found"));
  check("reviewer: Evidence details toggle keeps keyboard focus", await page.evaluate(() =>
    document.activeElement.id === "inspectorBtn"));
  check("status sync", (await txt("#statusbar")).includes("case: Werkzeug"));
  { const d = await txt("#dossier");
    check("lens names all four states", ["VERIFIED","MODEL CLAIM","UNSUPPORTED","UNCHECKED"].every((x) => d.includes(x))); }
  check("unsupported lockfile claim named", (await txt("#dossier")).includes("only one manifest was read"));
  await page.locator('[data-step="1"]').click(); await page.waitForTimeout(500);
  check("manual check labelled, payload not claimed (selected field only now)", (await txt("#cards")).includes("its payload was not saved"));
  // evidence steps
  await page.locator('[data-step="0"]').click(); await page.waitForTimeout(500);
  check("manifest step shows recorded lines", (await txt("#cards")).includes("Werkzeug==2.3.8"));
  await page.keyboard.press("ArrowRight"); await page.waitForTimeout(400);
  check("arrow moves evidence", await page.evaluate(() => window.__forensics.state.step) === 1);
  await page.locator('[data-step="3"]').click(); await page.waitForTimeout(400);
  check("plan card is a model claim", (await txt("#cards")).includes("MODEL CLAIM"));
  check("reviewer: selected plan rows not inflated to reading size", await page.evaluate(() =>
    parseFloat(getComputedStyle(document.querySelector(".card.sel .mini-plan p")).fontSize) <= 14));
  // switch case from context band: the gap case
  await page.locator('[data-case="gunicorn"]').click(); await page.waitForTimeout(1100);
  const gun = await txt("#cards");
  check("gunicorn not checked, never safe", gun.includes("not checked") && gun.includes("unknown, not safe"), gun.slice(0,220));
  check("gunicorn dossier unknown", (await txt("#dossier")).includes("unknown"));
  // lens off/on
  await page.locator("#lensBtn").click(); await page.waitForTimeout(300);
  check("lens toggle removes tags", !(await txt("#dossier")).includes("EVIDENCE LENS"));
  await page.locator("#lensBtn").click(); await page.waitForTimeout(300);
  await page.keyboard.press("Escape"); await page.waitForTimeout(900);
  check("esc returns to all cases", await page.locator(".strand.context").count() === 0);
  // reviewer adversarial: search, keyboard focus, query not dead in focus
  await page.locator("#search").fill("guni"); await page.waitForTimeout(300);
  check("search mutes non-matches", await page.locator(".strand.muted").count() === 7);
  await page.locator("#search").fill(""); await page.waitForTimeout(200);
  await page.locator('[data-case="Flask"]').focus();
  await page.keyboard.press("Enter"); await page.waitForTimeout(1100);
  check("keyboard Enter focuses a case", (await txt("#statusbar")).includes("case: Flask"));
  await page.locator('[data-query="unchecked"]').click(); await page.waitForTimeout(900);
  check("query from focus returns and applies", await page.locator(".strand.context").count() === 0
    && await page.locator(".strand.muted").count() === 3);
  await page.locator('[data-query="all"]').click(); await page.waitForTimeout(300);
  check("failed OSV is not 'nobody asked'", await page.evaluate(() => {
    const v = window.__forensics.verdict({}, { name: "x", osv: "not_checked",
      advisory: [{ status: "error" }] });
    return v.includes("failed") && !v.includes("Nobody asked"); }));
  // replay logical order
  await page.locator("#replayBtn").click(); await page.waitForTimeout(300);
  check("replay step 1 hides later pins", await page.locator(".pin.replay-hide").count() === 24);
  check("replay says not a timeline", (await txt("#replayBar")).includes("not a timeline"));
  await page.locator("#rExit").click(); await page.waitForTimeout(300);
  // v1 facts + flagged Werkzeug
  await page.locator('[data-run="v1"]').click(); await page.waitForTimeout(400);
  await page.locator('[data-case="Werkzeug"]').click(); await page.waitForTimeout(1100);
  check("v1 shared trace + id warnings", (await txt("#dossier")).includes("c2e2dfb1")
    && (await txt("#dossier")).includes("PYSEC-2026-2043"));
  check("v1 OSV duration is v1's", (await txt("#cards")).includes("465.53ms"));
  // a different recorded run is a different world, rebuilt on purpose;
  // continuity from here is measured on v1's own elements
  await page.evaluate(() => { window.__ref = document.querySelector('[data-case="Werkzeug"]'); });
  // trace forensics
  await page.locator('[data-mode="trace"]').click(); await page.waitForTimeout(360);
  const camMidFlight = await page.evaluate(() => ({ ...window.__forensics.cam }));
  await page.waitForTimeout(1200);
  check("signature: camera flies continuously, mid-flight sample between start and target",
    await page.evaluate((m) => m.y < -30 && window.__forensics.cam.y < m.y - 100
      && window.__forensics.cam.k === 1, camMidFlight), JSON.stringify(camMidFlight));
  check("signature: trace is the same world, cases still alive above", await page.evaluate(() =>
    document.querySelector('[data-case="Werkzeug"]') === window.__ref
    && document.querySelector("#traceWorld").parentElement.id === "world"
    && document.querySelectorAll(".strand").length === 8));
  const tr = await txt("#canvas");
  check("shared trace id + idle", tr.includes("c2e2dfb1c383436a917d22869d9908ae") && tr.includes("296.7s"));
  check("5.15min not latency", tr.includes("not latency"));
  check("demo separate trace + exact match", tr.includes("b7c44f6607aa4c4796622030060ba7b9") && tr.includes("exact"));
  check("no invented span positions", tr.includes("none are drawn"));
  await page.locator('[data-trace="v1"]').click(); await page.waitForTimeout(300);
  check("root inspect v1", (await txt("#canvas")).includes("sequential"));
  // diff
  await page.locator('[data-mode="diff"]').click(); await page.waitForTimeout(1300);
  check("signature: diff territory, same strand element", await page.evaluate(() =>
    document.querySelector('[data-case="Werkzeug"]') === window.__ref
    && document.querySelector("#diffWorld").parentElement.id === "world"));
  const df = await txt("#canvas");
  check("token ribbon numbers", df.includes("9,755") && df.includes("15,335") && df.includes("2,932"));
  check("one pair, confounds kept", df.includes("one run per harness") && df.includes("9,783 cached"));
  check("diff totals", df.includes("28,277") && df.includes("20,248"));
  await page.locator('[data-dstep="1"]').click(); await page.waitForTimeout(300);
  check("step1 identical tokens honesty", (await txt("#canvas")).includes("model varies on its own"));
  // presentation
  await page.keyboard.press("1"); await page.waitForTimeout(1200);
  await page.locator("#presentBtn").click(); await page.waitForTimeout(300);
  check("presentation hides chrome", await page.evaluate(() =>
    getComputedStyle(document.querySelector("#topbar")).display === "none"));
  check("presentation stage 1 manifest, not a timeline",
    (await txt("#presenter")).includes("Manifest") && (await txt("#presenter")).includes("not a timeline"));
  for (let i = 0; i < 5; i++) { await page.locator("#prNext").click(); await page.waitForTimeout(250); }
  { const pr = await txt("#presenter");
    check("presentation ends at verified fix, exact run id, one run caveat",
      pr.includes("Verified Fix") && pr.includes("exact") && pr.includes("One run proves that run")); }
  check("six presentation stages", await page.evaluate(() =>
    window.__forensics.presentStages().map((x) => x.t).join("|")
    === "Manifest|Tool Execution|Security Evidence|Model Claim|Trace Anomaly|Verified Fix"));
  check("signature: presentation walked the same canvas objects", await page.evaluate(() =>
    document.querySelector('[data-case="Werkzeug"]') === window.__ref
    && !!document.querySelector("#world .strand")
    && getComputedStyle(document.querySelector("#canvas")).display !== "none"));
  await page.keyboard.press("Escape"); await page.waitForTimeout(1100);
  check("signature: exit restores the state presentation borrowed", await page.evaluate(() =>
    window.__forensics.state.mode === "investigate" && !window.__forensics.state.focus
    && window.__forensics.cam.k === 1));
  await page.emulateMedia({ reducedMotion: "reduce" });
  check("signature: reduced motion lands the camera instantly", await page.evaluate(() => {
    window.__forensics.setMode("trace"); const y = window.__forensics.cam.y;
    window.__forensics.setMode("investigate");
    return y < -900 && window.__forensics.cam.y === 0; }));
  await page.emulateMedia({ reducedMotion: null }); await page.waitForTimeout(300);
  await page.locator("#motionBtn").click(); await page.waitForTimeout(200);
  check("reviewer: Motion off drops transition delays too, focus kept", await page.evaluate(() => {
    window.__forensics.focusCase("Flask");
    const cards = [...document.querySelectorAll(".card")];
    const ok = cards.length === 4 && cards.every((e) =>
      getComputedStyle(e).transitionDelay.split(",").every((x) => parseFloat(x) === 0))
      && document.activeElement.id === "motionBtn";
    window.__forensics.focusCase(null); return ok; }));
  check("effortless: Motion off lands the camera instantly, calm restores it", await page.evaluate(() => {
    window.__forensics.setMode("trace"); const y = window.__forensics.cam.y;
    window.__forensics.setMode("investigate");
    return y < -900 && window.__forensics.cam.y === 0 && window.__forensics.state.motionOff; }));
  await page.locator("#motionBtn").click(); await page.waitForTimeout(200);
  // reviewer: bugs the builder suite missed
  await page.locator('[data-run="demo"]').click(); await page.waitForTimeout(1000);
  await page.locator('[data-case="gunicorn"] .nm').click(); await page.waitForTimeout(1000);
  check("reviewer: bundled case is mouse-clickable (overlay does not eat it)", await page.evaluate(() =>
    window.__forensics.state.focus === "gunicorn"));
  await page.keyboard.press("Escape"); await page.waitForTimeout(900);
  await page.locator('[data-zoom="detail"]').click(); await page.waitForTimeout(800);
  await page.locator("#gapOpenBtn").click(); await page.waitForTimeout(900);
  check("reviewer: Bundle button works in Detail", await page.locator(".strand.in-bundle").count() === 5);
  await page.locator('[data-zoom="evidence"]').click(); await page.waitForTimeout(800);
  await page.locator('[data-mode="trace"]').click(); await page.waitForTimeout(1200);
  await page.locator('[data-case="Flask"]').focus(); await page.keyboard.press("Enter");
  await page.waitForTimeout(1000);
  check("reviewer: case from trace territory restores investigate + dossier", await page.evaluate(() =>
    window.__forensics.state.mode === "investigate" && window.__forensics.state.focus === "Flask"
    && document.querySelector("#dossier").classList.contains("open")));
  await page.locator('[data-mode="diff"]').click(); await page.waitForTimeout(1200);
  await page.locator("#camFit").click(); await page.waitForTimeout(800);
  check("reviewer: Fit in diff shows the whole territory", await page.evaluate(() =>
    document.querySelector("#diffWorld .view").getBoundingClientRect().bottom
      <= document.querySelector("#canvas").getBoundingClientRect().bottom));
  await page.keyboard.press("Escape"); await page.waitForTimeout(1200);
  check("reviewer: Esc leaves a territory", await page.evaluate(() =>
    window.__forensics.state.mode === "investigate"));
  await page.locator("#replayBtn").click(); await page.waitForTimeout(500);
  check("reviewer: replay step 1 does not spoil outcomes brightly", await page.evaluate(() =>
    getComputedStyle(document.querySelector("#gapBundle")).opacity === "0.12"));
  await page.keyboard.press("Escape"); await page.waitForTimeout(500);
  // live empty + refusal (no keys on this server)
  await page.locator('[data-run="live"]').click(); await page.waitForTimeout(500);
  check("live empty draws no recorded cases", await page.locator(".strand").count() === 0
    && (await txt("#canvas")).includes("No live run yet"));
  await page.locator("#emptyLive").click(); await page.waitForTimeout(400);
  await page.locator("#runSubmit").click(); await page.waitForTimeout(900);
  check("live refusal honest 503", (await txt("#runOut")).includes("503")
    && (await txt("#runOut")).includes("no run was made"));
  check("no page errors recorded", errs.length === 0, errs.join("; "));
  // 1440 focus fits
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator("#liveClose").click();
  await page.locator('[data-mode="trace"]').click(); await page.waitForTimeout(500);
  check("recorded trace never under LIVE label", (await txt("#runPill")).includes("RECORDED")
    && (await txt("#canvas")).includes("c2e2dfb1"));
  await page.locator('[data-run="demo"]').click(); await page.waitForTimeout(400);
  await page.locator('[data-case="Werkzeug"]').click(); await page.waitForTimeout(1200);
  check("1440 no page overflow", await page.evaluate(() =>
    document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight));
  check("1440 cards above context band", await page.evaluate(() => {
    const c = document.querySelector("#cards").getBoundingClientRect();
    const s = [...document.querySelectorAll(".strand.context")].map((e) => e.getBoundingClientRect().y);
    return c.bottom <= Math.min(...s) + 6; }));
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(600);
  check("resize back keeps focus, no overflow", await page.locator(".card").count() === 4
    && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // polish reviewer: bugs the polish suite missed
  if (await page.evaluate(() => document.querySelector("#dossier").classList.contains("open"))) {
    await page.locator("#inspectorBtn").click(); await page.waitForTimeout(500); }
  await page.locator('[data-step="3"]').click(); await page.waitForTimeout(800);
  check("polish reviewer: selected plan hides no MODEL CLAIM tag below its scroll",
    await page.evaluate(() => { const e = document.querySelector(".card.sel");
      return e.scrollHeight <= e.clientHeight + 1
        && e.querySelector(".evtag").textContent.includes("MODEL CLAIM"); }));
  await page.keyboard.press("Escape"); await page.waitForTimeout(900);
  if (await page.evaluate(() =>
      getComputedStyle(document.querySelector("#contextbar")).display === "none")) {
    await page.locator("#toolsBtn").click(); await page.waitForTimeout(300); }
  await page.locator('[data-zoom="detail"]').click(); await page.waitForTimeout(900);
  check("polish reviewer: Detail finding never prints through the station records",
    await page.evaluate(() =>
      getComputedStyle(document.querySelector(".head-find")).display === "none"));
  await page.locator('[data-zoom="map"]').click(); await page.waitForTimeout(800);
  check("polish reviewer: Map labels every lead and quiet model claim",
    await page.evaluate(() =>
      [...document.querySelectorAll('.w-lead .pin[data-ev="claim"] .pst,.w-quiet .pin[data-ev="claim"] .pst')]
        .every((e) => getComputedStyle(e).display !== "none")));
  await page.locator('[data-zoom="evidence"]').click(); await page.waitForTimeout(800);
  await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(600);
  await page.locator('[data-mode="trace"]').click(); await page.waitForTimeout(1400);
  check("polish reviewer: Trace arrives fitted at 1440, note inside the frame",
    await page.evaluate(() =>
      document.querySelector("#traceWorld .view").getBoundingClientRect().bottom
        <= document.querySelector("#canvas").getBoundingClientRect().bottom + 1));
  await page.locator('[data-trace="v1"]').click(); await page.waitForTimeout(800);
  check("polish reviewer: inspecting a root never pushes the trace past the frame",
    await page.evaluate(() =>
      document.querySelector("#traceWorld .view").getBoundingClientRect().bottom
        <= document.querySelector("#canvas").getBoundingClientRect().bottom + 1));
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(600);
  await page.locator('[data-mode="investigate"]').click(); await page.waitForTimeout(1200);
  await page.locator("#presentBtn").click(); await page.waitForTimeout(1400);
  await page.locator('[data-pr="4"]').click();
  /* wait for the flight to settle, not a fixed clock: on a busy VM the
     same flight measured past 1600ms, settled margin is 5px */
  await page.waitForFunction(() =>
    document.querySelector("#traceWorld .view").getBoundingClientRect().bottom
      <= document.querySelector(".pr-caption").getBoundingClientRect().top,
    null, { timeout: 6000 }).catch(() => {});
  check("polish reviewer: presentation anomaly ends above its caption",
    await page.evaluate(() =>
      document.querySelector("#traceWorld .view").getBoundingClientRect().bottom
        <= document.querySelector(".pr-caption").getBoundingClientRect().top));
  await page.keyboard.press("Escape"); await page.waitForTimeout(900);
  await ctx.close();

  /* scripted live: real server + tools, stub model, XSS in plan/advisory */
  server.child.kill(); server = await startServer(0);
  const ctx2 = await browser.newContext({ viewport: { width: 1600, height: 950 } });
  const p2 = await ctx2.newPage();
  const errs2 = []; p2.on("pageerror", (e) => errs2.push(e.message));
  await p2.goto(server.base, { waitUntil: "networkidle" });
  await p2.locator("#liveBtn").click(); await p2.waitForTimeout(400);
  await p2.locator("#fRepo").fill("example/project");
  await p2.locator("#fManifest").fill("requirements.txt");
  await p2.locator("#runSubmit").click();
  /* the scripted run itself, not a fixed 2500ms that a busy VM exceeds */
  await p2.waitForFunction(() => document.querySelectorAll(".strand").length === 4,
    null, { timeout: 15000 }).catch(() => {});
  check("scripted live strands", await p2.locator(".strand").count() === 4);
  check("live pill, not recorded", (await p2.locator("#runPill").innerText()).includes("LIVE"));
  check("XSS never executed", await p2.evaluate(() => window.__xss === undefined));
  check("reviewer: live gaps say unchecked and their real count, not 'the five'",
    await p2.evaluate(() => { const t = document.querySelector("#canvas").innerText;
      return t.includes("Show the 2") && t.includes("2 unchecked") && !t.includes("never checked"); }));
  await p2.locator('[data-case="Flask"]').click(); await p2.waitForTimeout(1200);
  await p2.locator("#inspectorBtn").click(); await p2.waitForTimeout(500);
  const live = await p2.locator("#dossier").innerText();
  check("live Flask advisories + escaped plan", live.includes("GHSA-test-1") && await p2.evaluate(() => window.__xss === undefined));
  check("live unsupported latest-features caught", live.includes("unsupported_claim") || live.includes("UNSUPPORTED"));
  await p2.locator('[data-case="broken-pkg"]').click(); await p2.waitForTimeout(1100);
  await p2.locator('[data-step="1"]').click(); await p2.waitForTimeout(500);
  const broken = await p2.locator("#cards").innerText();
  check("failed lookup is not a result (selected field only now)", broken.includes("failed") && broken.includes("not a result"));
  await p2.locator('[data-step="2"]').click(); await p2.waitForTimeout(500);
  check("broken OSV unchecked", (await p2.locator("#cards").innerText()).includes("not checked"));
  check("reviewer: live groups never say recorded", await p2.evaluate(() =>
    !document.querySelector("#canvas").innerText.includes("recorded answers")
    && !document.querySelector("#canvas").innerText.includes("recorded evidence")));
  check("no recorded Werkzeug in live", !(await p2.locator("#canvas").innerText()).includes("Werkzeug"));
  check("no page errors live", errs2.length === 0, errs2.join("; "));
  await ctx2.close();
} finally { await browser.close(); server.child.kill(); }
process.exit(finish());
