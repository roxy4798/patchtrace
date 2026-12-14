#!/usr/bin/env node
/* RC verification: rapid clicking, repeated case chains and
   interruptions, per frame. The audit rapid sequence verbatim
   (Werkzeug, Flask, Trace, Tokens, Overview, click, Werkzeug) at
   130ms repeated plus 50/80/200/300ms, all 8 cases forward and back
   at 80/130/250/400ms, Escape/back/mode/step/details/zoom/Tools
   interruptions, at 1920 and 1440. All-text overlap sampler copied
   from motion-review-probe.mjs (same >=.06, >24px2 line, never
   loosened); clear-text set and .35 line copied from
   motion-overlap.mjs; focused anchor wire must stay >=.5 on screen.
   Limits: DOM clicks on the real handlers (a mode+case sequence can
   name a case a mouse could not reach mid-flight, so this is
   stricter than a hand), sampled frames on a busy VM, two sizes,
   recorded run. Flicker inside a rapid phase is the clicks
   themselves, so it is not scored here; jumps and camera are.
   Usage: flock /tmp/patchtrace-chromium.lock node tests/rc-rapid-stress.mjs */
import { startServer, launchBrowser, makeChecker } from "./browser-harness.mjs";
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

const metrics=()=>{
 window.__phase="load"; window.__S=[];
 const PRESENT=".strand .nm,.strand .pin .val,.strand .pin-st,#canvasHead h1,#canvasHead .head-find p,.focus-head h1,.focus-head .sub,.card .k,.card .big,.group .g-label,.station-head h2,.bundle-fact strong,.band-label,.territory h1,.territory .lede,.trace-id,.territory .note,.detail b,.pr-caption h1,.pr-caption p,.empty h1,.empty p";
 const eff=e=>{let o=1;for(let n=e;n&&n!==document.body;n=n.parentElement){const s=getComputedStyle(n);if(s.display==="none"||s.visibility==="hidden")return 0;o*=+s.opacity;if(!o)break;}return o;};
 const tick=t=>{requestAnimationFrame(tick); if(!document.querySelector(".strand"))return;
  const pres=[];
  document.querySelectorAll(PRESENT).forEach(e=>{const b=e.getBoundingClientRect();const o=eff(e);
   if(o>=.35&&b.width>2&&b.height>2&&b.right>0&&b.bottom>0&&b.left<innerWidth&&b.top<innerHeight)
    pres.push((e.closest(".strand")?.dataset.case||"")+":"+(e.className||e.tagName)+":"+(e.textContent.trim().slice(0,24))+"@"+Math.round(b.left)+","+Math.round(b.top)+" o"+o.toFixed(2));});
  const w=document.querySelector("#world"); const m=w?new DOMMatrixReadOnly(getComputedStyle(w).transform):new DOMMatrixReadOnly();
  const strands=[...document.querySelectorAll(".strand")].map(e=>{const b=e.getBoundingClientRect();const wire=e.querySelector(".wire");return{id:e.dataset.case,cls:e.className,b:[b.left,b.top,b.right,b.bottom].map(x=>Math.round(x)),o:+eff(e).toFixed(3),wire:wire?+eff(wire).toFixed(3):null};});
  const st=window.__forensics?.state;
  window.__S.push({t:Math.round(t),ph:window.__phase,pres,cam:[Math.round(m.e),Math.round(m.f),+m.a.toFixed(3)],strands,
   st:st?{mode:st.mode,focus:st.focus,step:st.step,gap:st.gapOpen,tools:st.toolsOpen,zoom:st.zoom}:null,
   trav:document.querySelector("#canvas")?.classList.contains("travelling")});};
 requestAnimationFrame(tick);
};

const server=await startServer(); const browser=await launchBrowser();
const {check,finish}=makeChecker();
const RAPID=['[data-case="Werkzeug"]','[data-case="Flask"]','[data-mode="trace"]','[data-mode="diff"]','[data-mode="investigate"]','[data-case="click"]','[data-case="Werkzeug"]'];
const CASES=["Flask","Werkzeug","Flask-Cors","Flask-RESTful","gunicorn","itsdangerous","python-decouple","click"];
try{
for(const [W,H] of [[1920,1080],[1440,900]]){
 const ctx=await browser.newContext({viewport:{width:W,height:H},locale:"en-US",timezoneId:"Asia/Jakarta"});
 const page=await ctx.newPage(); const errs=[]; page.on("pageerror",e=>errs.push(e.message));
 await page.addInitScript(sampler); await page.addInitScript(metrics);
 await page.goto(server.base,{waitUntil:"commit"}); await page.waitForTimeout(1100);
 const click=async(sel)=>page.evaluate(x=>{const e=document.querySelector(x); if(e)e.click(); return !!e;},sel);
 const phase=n=>page.evaluate(x=>{window.__phase=x;},n);
 /* audit state before its rapid phase: Tools open, sheaf open, Evidence */
 await click("#toolsBtn"); await page.waitForTimeout(900);
 await click('[data-query="unchecked"]'); await page.waitForTimeout(900);
 await click('[data-query="all"]'); await page.waitForTimeout(900);
 const reset=async()=>{ await phase("reset");
   await page.evaluate(()=>document.querySelector('[data-mode="investigate"]')?.click());
   await page.waitForTimeout(400);
   await page.evaluate(()=>document.querySelector("#backBtn")?.click());
   await page.waitForTimeout(1300); };
 for(let i=0;i<4;i++){ await phase(`rapid130-${i}`);
   for(const sel of RAPID){ await click(sel); await page.waitForTimeout(130); }
   await page.waitForTimeout(1400); await reset(); }
 for(const iv of [50,80,200,300]) for(let i=0;i<2;i++){ await phase(`rapid${iv}-${i}`);
   for(const sel of RAPID){ await click(sel); await page.waitForTimeout(iv); }
   await page.waitForTimeout(1400); await reset(); }
 for(const iv of [80,130,250,400]){ await phase(`chain${iv}`);
   for(const c of CASES){ await click(`[data-case="${c}"]`); await page.waitForTimeout(iv); }
   for(const c of [...CASES].reverse()){ await click(`[data-case="${c}"]`); await page.waitForTimeout(iv); }
   await page.waitForTimeout(1400); await reset(); }
 const seq=async(name,steps)=>{await phase(name);
   for(const [sel,wait] of steps){ if(sel==="ESC")await page.keyboard.press("Escape"); else await click(sel); await page.waitForTimeout(wait);}
   await page.waitForTimeout(1400); await reset();};
 await seq("int-escape100",[['[data-case="Werkzeug"]',100],["ESC",100],['[data-case="click"]',100],["ESC",0]]);
 await seq("int-back100",[['[data-case="Werkzeug"]',600],['[data-case="Flask"]',100],["#backBtn",100],['[data-case="gunicorn"]',0]]);
 await seq("int-mode-bounce",[['[data-mode="trace"]',130],['[data-mode="diff"]',130],['[data-mode="trace"]',130],['[data-mode="investigate"]',130],['[data-mode="trace"]',130],['[data-mode="investigate"]',0]]);
 await seq("int-same-case",[['[data-case="Werkzeug"]',80],['[data-case="Werkzeug"]',80],['[data-case="Werkzeug"]',0]]);
 await seq("int-steps-rapid",[['[data-case="Werkzeug"]',1300],['[data-step="0"]',80],['[data-step="3"]',80],['[data-step="1"]',80],['[data-case="Flask"]',100],['[data-step="0"]',0]]);
 await seq("int-details-switch",[['[data-case="Werkzeug"]',1300],["#inspectorBtn",150],['[data-case="click"]',150],["#inspectorBtn",0]]);
 await seq("int-zoom-case",[['[data-zoom="detail"]',150],['[data-case="Werkzeug"]',150],["#backBtn",150],['[data-zoom="evidence"]',0]]);
 await seq("int-tools-case",[["#toolsBtn",100],['[data-case="Werkzeug"]',100],["#toolsBtn",100],['[data-case="Flask"]',0]]);
 const R=await page.evaluate(()=>({S:window.__S,clashes:window.__clashes,through:window.__through,frames:window.__frames,phases:window.__phases}));
 console.log(`\n#### ${W}x${H} all-text frames=${R.frames} metrics frames=${R.S.length} errors=${errs.join("|")||"none"}`);
 for(const [k,v] of Object.entries(R.clashes)) console.log(`  CLASH ${k} ${v.a}px2 x${v.frames}f o${v.o}`);
 for(const [k,v] of Object.entries(R.through)) console.log(`  THROUGH ${k} ${v.a}px2 x${v.frames}f o${v.o}`);
 let worstMin=99,anchorBad=0,anchorSeen=0,worstCam=0,worstJump=0;
 const phases=[...new Set(R.S.map(s=>s.ph))].filter(p=>p!=="load"&&p!=="reset");
 for(const ph of phases){
   const ss=R.S.filter(s=>s.ph===ph); if(!ss.length)continue;
   const min=Math.min(...ss.map(s=>s.pres.length)); worstMin=Math.min(worstMin,min);
   let seen=0,lost=0,ww=1,off=0;
   for(const s of ss){ if(!s.st?.focus)continue; const a=s.strands.find(x=>x.id===s.st.focus); if(!a)continue;
     if(a.b[2]>0&&a.b[3]>0&&a.b[0]<W&&a.b[1]<H){seen++;ww=Math.min(ww,a.wire??0);if((a.wire??0)<.5)lost++;} else off++; }
   anchorSeen+=seen; anchorBad+=lost;
   let cam=0,jump=0;
   for(let i=1;i<ss.length;i++){const a=ss[i-1],b=ss[i],dt=Math.max(b.t-a.t,1);
     cam=Math.max(cam,Math.hypot(b.cam[0]-a.cam[0],b.cam[1]-a.cam[1])/dt);
     for(const x of b.strands){const y=a.strands.find(z=>z.id===x.id); if(y) jump=Math.max(jump,Math.hypot(x.b[0]-y.b[0],x.b[1]-y.b[1])*16.7/dt);}}
   worstCam=Math.max(worstCam,cam); worstJump=Math.max(worstJump,jump);
   console.log(`${ph}: frames=${ss.length} minClear=${min} anchorSeen=${seen} anchorLost=${lost} worstWire=${seen?ww:"-"} focusOffscreen=${off} cam=${cam.toFixed(2)}px/ms screenJump=${jump.toFixed(1)}px/16.7ms`);
   for(const s of ss.filter(x=>x.pres.length<3).slice(0,4))
     console.log(`   LOW t=${s.t} clear=${s.pres.length} cam=${s.cam} st=${JSON.stringify(s.st)} pres=${JSON.stringify(s.pres)}`);
 }
 check(`${W}: no all-text overlap in rapid/chains/interruptions`,!Object.keys(R.clashes).length,`${Object.keys(R.clashes).length} pairs, ${R.frames} frames`);
 check(`${W}: no text through translucent card`,!Object.keys(R.through).length,`${Object.keys(R.through).length} pairs`);
 check(`${W}: at least 3 clear canvas texts every sampled frame`,worstMin>=3,`worst ${worstMin}`);
 check(`${W}: focused anchor wire >=.5 whenever on screen`,anchorBad===0&&anchorSeen>0,`lost ${anchorBad}/${anchorSeen}`);
 check(`${W}: camera never cuts (<=6px/ms)`,worstCam<=6,`${worstCam.toFixed(2)}px/ms`);
 check(`${W}: no screen teleport (<=180px/16.7ms)`,worstJump<=180,`${worstJump.toFixed(1)}px`);
 check(`${W}: no page errors`,!errs.length,errs.join("|")||"none");
 await ctx.close();
}
} finally { await browser.close(); server.child.kill(); }
process.exit(finish());
