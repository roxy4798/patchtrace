#!/usr/bin/env node
/* Independent review probe: ALL text nodes in #canvas (minus floating
   .cam pill), #dossier, #presenter -- not the builder's selector list.
   Same line: eff opacity >=.06 (incl colour alpha), >24px2, per line
   fragment, clipped by overflow ancestors + viewport.
   Occlusion: opaque surface (o>=.99, bg alpha 1) covering the shared
   rect excuses a pair ONLY if not both texts live inside that surface
   and no non-descendant text is in a higher layer than the surface. */
import fs from "node:fs";
import { startServer, launchBrowser } from "./browser-harness.mjs";

const sampler = () => {
  window.__phase = "load"; window.__clashes={}; window.__through={}; window.__frames=0; window.__phases={};
  const tick = (t) => {
    requestAnimationFrame(tick);
    if (!document.querySelector("#canvas")) return;
    const csCache = new Map(), effCache = new Map();
    const cs = (e) => { if (!csCache.has(e)) csCache.set(e, getComputedStyle(e)); return csCache.get(e); };
    const eff = (e) => {
      if (effCache.has(e)) return effCache.get(e);
      let o = 1;
      for (let n = e; n && n !== document.body; n = n.parentElement) {
        const s = cs(n);
        if (s.display === "none" || s.visibility === "hidden") { o = 0; break; }
        o *= +s.opacity; if (!o) break; }
      effCache.set(e, o); return o; };
    const alphaOf = (c) => { const m = c.match(/^rgba\(([^)]+)\)$/); return m ? parseFloat(m[1].split(",")[3]) : 1; };
    const layer = (e) => e.closest("#presenter") ? 3 : e.closest("#dossier") ? 2 : 1;
    const surfEls = [...document.querySelectorAll(".card,.pr-caption,.pr-top,.bundle-fact,.replay.on,#dossier,.bundle-btn")];
    const surfaces = surfEls.map((e, i) => { const b = e.getBoundingClientRect();
      return { i, id: e.className + (e.id ? "#" + e.id : "") + (e.dataset.step ?? ""),
        b: [b.left, b.top, b.right, b.bottom], o: Math.round(eff(e) * 1000) / 1000,
        alpha: alphaOf(cs(e).backgroundColor), layer: layer(e),
        card: e.classList.contains("card") }; });
    const texts = []; let seq = 0;
    for (const rootSel of ["#canvas", "#dossier", "#presenter"]) {
      const root = document.querySelector(rootSel); if (!root) continue;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        const txt = n.textContent.trim(); if (!txt) continue;
        const e = n.parentElement; if (!e || e.closest(".cam") || e.closest("script,style")) continue;
        const det = e.closest("details:not([open])"); if (det && !e.closest("summary")) continue;
        let o = eff(e) * alphaOf(cs(e).color);
        if (o < .05) continue;
        const r = document.createRange(); r.selectNodeContents(n);
        const rects = [...r.getClientRects()]; if (!rects.length) continue;
        // clip chain
        let clip = [0, 0, innerWidth, innerHeight];
        for (let a = e; a && a !== document.body; a = a.parentElement) {
          const s = cs(a);
          if (/hidden|auto|scroll|clip/.test(s.overflowX + s.overflowY)) {
            const c = a.getBoundingClientRect();
            clip = [Math.max(clip[0], c.left), Math.max(clip[1], c.top),
              Math.min(clip[2], c.right), Math.min(clip[3], c.bottom)]; } }
        const mySeq = seq++;
        const strand = e.closest(".strand")?.dataset.case;
        const id = (rootSel.slice(1) + ":" + (e.className?.baseVal ?? e.className ?? e.tagName)
          + (strand ? "@" + strand : "") + " '" + txt.slice(0, 34) + "'").replace(/\s+/g, " ");
        const surf = surfEls.map((s, i) => s.contains(e) ? i : -1).filter((i) => i >= 0);
        for (const b of rects) {
          const box = [Math.max(b.left, clip[0]), Math.max(b.top, clip[1]),
            Math.min(b.right, clip[2]), Math.min(b.bottom, clip[3])];
          if (box[2] - box[0] > 2 && box[3] - box[1] > 2)
            texts.push({ seq: mySeq, id, b: box.map((x) => Math.round(x * 10) / 10),
              o: Math.round(o * 1000) / 1000, surf, layer: layer(e) }); }
      }
    }
    window.__frames++; window.__phases[window.__phase]=(window.__phases[window.__phase]||0)+1;
    const rect=(a,b)=>[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])];
    const area=(r)=>Math.max(0,r[2]-r[0])*Math.max(0,r[3]-r[1]);
    const eye=texts.filter(x=>x.o>=.06).sort((a,b)=>a.b[0]-b.b[0]);
    const opaque=surfaces.filter(x=>x.o>=.99&&x.alpha>=1);
    const excused=(r,a,b)=>opaque.some(x=>{
      if(!(x.b[0]<=r[0]+1&&x.b[1]<=r[1]+1&&x.b[2]>=r[2]-1&&x.b[3]>=r[3]-1))return false;
      const aIn=a.surf.includes(x.i),bIn=b.surf.includes(x.i);
      if(aIn&&bIn)return false;
      if(!aIn&&a.layer>x.layer)return false;
      if(!bIn&&b.layer>x.layer)return false;
      return true;});
    for(let i=0;i<eye.length;i++)for(let j=i+1;j<eye.length;j++){
      if(eye[j].b[0]>=eye[i].b[2])break;
      if(eye[i].seq===eye[j].seq)continue;
      const r=rect(eye[i].b,eye[j].b),a=area(r);
      if(a>24&&!excused(r,eye[i],eye[j])){
        const k=window.__phase+" | "+eye[i].id+" x "+eye[j].id;
        const c=window.__clashes[k]||(window.__clashes[k]={a:0,frames:0,o:""});
        c.frames++; if(a>c.a){c.a=Math.round(a);c.o=eye[i].o+"/"+eye[j].o;}}}
    for(const c of surfaces.filter(x=>x.card&&x.o>=.06&&x.o<.99))
      for(const x of eye.filter(y=>!y.surf.includes(c.i)&&y.layer<=1)){
        const a=area(rect(c.b,x.b));
        if(a>24){const k=window.__phase+" | "+x.id+" through "+c.id;
          const d=window.__through[k]||(window.__through[k]={a:0,frames:0,o:""});
          d.frames++; if(a>d.a){d.a=Math.round(a);d.o=x.o+"/"+c.o;}}}
  };
  requestAnimationFrame(tick);
};

const { base, child } = await startServer();
const browser = await launchBrowser();
const SHOT = "/tmp/rc-review-shots"; fs.mkdirSync(SHOT, { recursive: true });
let samples, errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US", timezoneId: "Asia/Jakarta" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(sampler);
  const act = async (name, sel, wait = 1100) => {
    const ok = await page.evaluate(([n, s]) => { window.__phase = n;
      const e = s ? document.querySelector(s) : null; if (e) e.click(); return !s || !!e; }, [name, sel]);
    if (!ok) console.log("MISSING", name, sel);
    await page.waitForTimeout(wait); };
  const phase = (n) => page.evaluate((x) => { window.__phase = x; }, n);
  const shot = (n) => page.screenshot({ path: `${SHOT}/${n}.png` });
  const search = async (name, v, wait = 900) => { await page.evaluate(([n, x]) => {
    window.__phase = n; const s = document.querySelector("#search");
    if (s) { s.value = x; s.dispatchEvent(new Event("input", { bubbles: true })); } }, [name, v]);
    await page.waitForTimeout(wait); };

  await page.goto(base, { waitUntil: "commit" });
  await page.waitForTimeout(1100);
  await act("tools", "#toolsBtn", 900);

  /* A: case switches the builder never did */
  await act("in-itsdangerous", '[data-case="itsdangerous"]', 1300);
  await act("sw-its-cors", '[data-case="Flask-Cors"]', 1400);
  await act("sw-cors-decouple", '[data-case="python-decouple"]', 1400);
  await act("sw-decouple-werk", '[data-case="Werkzeug"]', 1400);
  await act("sw-werk-its", '[data-case="itsdangerous"]', 1400); await shot("a-switch-its");
  await act("back-a", "#backBtn", 1100);

  /* B: query x zoom crosses */
  await act("q-unchecked", '[data-query="unchecked"]', 1100);
  await act("q-unchecked-detail", '[data-zoom="detail"]', 1400); await shot("b-unchecked-detail");
  await act("detail-q-flagged", '[data-query="flagged"]', 1200); await shot("b-detail-flagged");
  await act("flagged-map", '[data-zoom="map"]', 1200);
  await act("map-q-found", '[data-query="found"]', 1100);
  await act("found-detail", '[data-zoom="detail"]', 1400);
  await search("detail-search-flask", "flask", 1100); await shot("b-detail-search");
  await search("detail-search-clear", "", 900);
  await act("detail-lens-off", "#lensBtn", 800);
  await act("detail-lens-on", "#lensBtn", 800);
  await act("detail-tools-close", "#toolsBtn", 1000); await shot("b-detail-tools-closed");
  await act("detail-tools-open", "#toolsBtn", 1000);
  await act("b-evidence", '[data-zoom="evidence"]', 1200);
  await act("b-q-all", '[data-query="all"]', 1100);

  /* C: dossier/details open, scrolled, resize, switch while open */
  await act("c-focus-flask", '[data-case="Flask"]', 1300);
  await act("c-inspector", "#inspectorBtn", 1000);
  await phase("c-dossier-scroll");
  await page.evaluate(() => { const d = document.querySelector(".dossier-in"); if(d) d.scrollTop = d.scrollHeight; });
  await page.waitForTimeout(500); await shot("c-dossier-scrolled");
  await page.evaluate(() => { window.__phase = "c-plan-details";
    document.querySelectorAll("#dossier details").forEach((d) => { d.open = true; });
    const d = document.querySelector(".dossier-in"); if(d) d.scrollTop = d.scrollHeight / 2; });
  await page.waitForTimeout(600); await shot("c-plan-open");
  await phase("c-resize-details-open");
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(1000);
  await shot("c-resized-1920-details");
  await act("c-switch-details-open", '[data-case="gunicorn"]', 1500); await shot("c-switch-details");
  await phase("c-resize-back");
  await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(900);
  await act("c-back", "#backBtn", 1100);

  /* D: real hover */
  await phase("d-hover");
  for (const name of ["Flask", "gunicorn", "click"]) {
    const b = await page.evaluate((n) => { const e = document.querySelector(`[data-case="${n}"] .nm`);
      if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; }, name);
    if (b) { await page.mouse.move(b[0], b[1], { steps: 8 }); await page.waitForTimeout(450); } }
  await shot("d-hover");

  /* E: interruptions in other orders / mid-flight */
  await phase("e-detail-then-focus-mid");
  await page.evaluate(() => document.querySelector('[data-zoom="detail"]')?.click());
  await page.waitForTimeout(150);
  await page.evaluate(() => document.querySelector('[data-case="Werkzeug"]')?.click());
  await page.waitForTimeout(1500); await shot("e-detail-focus-mid");
  await act("e-back1", "#backBtn", 1100);
  await act("e-evidence", '[data-zoom="evidence"]', 1200);
  await phase("e-query-detail-focus-rapid");
  for (const s of ['[data-query="unchecked"]', '[data-zoom="detail"]', '[data-case="click"]', '[data-query="all"]']) {
    await page.evaluate((x) => document.querySelector(x)?.click(), s); await page.waitForTimeout(120); }
  await page.waitForTimeout(1500);
  await act("e-evidence2", '[data-zoom="evidence"]', 1200);
  await act("e-focus-flask", '[data-case="Flask"]', 1400);
  await phase("e-switch-midflight");
  await page.evaluate(() => document.querySelector('[data-case="Flask-RESTful"]')?.click());
  await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('[data-case="gunicorn"]')?.click());
  await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('[data-case="click"]')?.click());
  await page.waitForTimeout(1600); await shot("e-switch-midflight-settled");
  await phase("e-modes-rapid");
  for (const s of ['[data-mode="trace"]', '[data-mode="diff"]', '[data-mode="investigate"]', '[data-case="Werkzeug"]']) {
    await page.evaluate((x) => document.querySelector(x)?.click(), s); await page.waitForTimeout(150); }
  await page.waitForTimeout(1600);
  await act("e-back2", "#backBtn", 1100);
  await phase("e-present-escape-mid");
  await page.evaluate(() => document.querySelector("#presentBtn")?.click());
  await page.waitForTimeout(220); await page.keyboard.press("Escape");
  await page.waitForTimeout(1400);

  /* F: presentation with ALL text (builder only sampled caption) */
  await act("f-present-0", "#presentBtn", 1400);
  for (let i = 1; i <= 5; i++) { await act("f-present-" + i, "#prNext", 1400); if (i === 3) await shot("f-present-3"); }
  await phase("f-present-exit"); await page.keyboard.press("Escape"); await page.waitForTimeout(1400);

  /* G: replay generic + rapid next */
  await act("g-replay", "#replayBtn", 900);
  await phase("g-replay-rapid");
  for (let i = 0; i < 3; i++) { await page.evaluate(() => document.querySelector("#rNext")?.click()); await page.waitForTimeout(130); }
  await page.waitForTimeout(1000); await shot("g-replay");
  await act("g-replay-exit", "#rExit", 900);

  /* H: trace/tokens generic (detail values, diff numbers...) */
  await act("h-trace", '[data-mode="trace"]', 1500);
  await act("h-trace-v1", '[data-trace="v1"]', 1000); await shot("h-trace-v1");
  await act("h-trace-demo", '[data-trace="demo"]', 1000);
  await act("h-tokens", '[data-mode="diff"]', 1500);
  for (const i of [2, 3, 4, 1]) await act("h-dstep-" + i, `[data-dstep="${i}"]`, 700);
  await shot("h-tokens");
  await act("h-home", '[data-mode="investigate"]', 1500);

  /* I: v1 / v2 runs per frame */
  await act("i-run-v1", '[data-run="v1"]', 1300); await shot("i-v1");
  const v1cases = await page.evaluate(() => [...document.querySelectorAll(".strand")].map((e) => e.dataset.case));
  console.log("v1 cases", v1cases.join(","));
  await act("i-v1-detail", '[data-zoom="detail"]', 1400); await shot("i-v1-detail");
  await act("i-v1-evidence", '[data-zoom="evidence"]', 1200);
  if (v1cases[0]) await act("i-v1-focus", `[data-case="${v1cases[0]}"]`, 1400);
  if (v1cases[3]) await act("i-v1-switch", `[data-case="${v1cases[3]}"]`, 1400);
  await act("i-v1-back", "#backBtn", 1100);
  await act("i-run-v2", '[data-run="v2"]', 1300); await shot("i-v2");
  await act("i-v2-q-unchecked", '[data-query="unchecked"]', 1100);
  await act("i-v2-trace", '[data-mode="trace"]', 1500);
  await act("i-v2-home", '[data-mode="investigate"]', 1500);
  await act("i-run-demo", '[data-run="demo"]', 1300);


  /* J: zoom x focus (builder cases were Evidence only) */
  await act("j-detail", '[data-zoom="detail"]', 1400);
  await act("j-detail-focus-werk", '[data-case="Werkzeug"]', 1400);
  await page.evaluate(() => { window.__phase = "j-detail-back-werk"; document.querySelector("#backBtn")?.click(); });
  await page.waitForTimeout(45); await shot("j-detail-back-mid");
  await page.waitForTimeout(1200);
  for (const n of ["Flask","Flask-Cors","Flask-RESTful","gunicorn","itsdangerous","python-decouple","click"]) {
    await act("j-detail-in-" + n, `[data-case="${n}"]`, 1300);
    await act("j-detail-out-" + n, "#backBtn", 1200);
  }
  await act("j-detail-focus-flask", '[data-case="Flask"]', 1300);
  await act("j-detail-switch-guni", '[data-case="gunicorn"]', 1400);
  await act("j-detail-back2", "#backBtn", 1200);
  await act("j-map", '[data-zoom="map"]', 1300);
  for (const n of ["Werkzeug","click","Flask-Cors"]) {
    await act("j-map-in-" + n, `[data-case="${n}"]`, 1300);
    await act("j-map-out-" + n, "#backBtn", 1200);
  }
  await act("j-evidence", '[data-zoom="evidence"]', 1200);

  samples = await page.evaluate(() => ({clashes:window.__clashes,through:window.__through,frames:window.__frames,phases:window.__phases}));
  await ctx.close();
} finally { await browser.close(); child.kill(); }

const {clashes, through} = samples;
const phases = Object.keys(samples.phases);
console.log(`${samples.frames} frames, ${phases.length} phases: ${phases.join(" ")}`);
console.log("page errors:", errors.length ? errors : "none");
console.log(`CLASH pairs ${Object.keys(clashes).length}`);
for (const [k, v] of Object.entries(clashes).sort((a, b) => b[1].a - a[1].a))
  console.log(`  CLASH ${k} ${v.a}px2 x${v.frames}f o${v.o}`);
console.log(`THROUGH pairs ${Object.keys(through).length}`);
for (const [k, v] of Object.entries(through).sort((a, b) => b[1].a - a[1].a))
  console.log(`  THROUGH ${k} ${v.a}px2 x${v.frames}f o${v.o}`);

process.exit(Object.keys(clashes).length || Object.keys(through).length || errors.length ? 1 : 0);
