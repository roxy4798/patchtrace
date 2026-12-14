/* Shared local browser-test harness. Starts the real Python server (or
   the test-only scripted one) on 127.0.0.1, drives the Chromium already
   on this VM, never contacts production or any outside host. */
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url), home = os.homedir();

export function python() {
  const venv = path.join(ROOT, "..", ".venv", "bin", "python");
  return process.env.PATCHTRACE_PYTHON || (fs.existsSync(venv) ? venv : "python3");
}
async function freePort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
}
const get = (url) => new Promise((resolve, reject) => {
  http.get(url, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); })
    .on("error", reject);
});
export async function startServer(scriptedDelay = null) {
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" };
  delete env.GEMINI_API_KEY; delete env.SENTRY_DSN; delete env.NODE_USE_ENV_PROXY;
  const args = scriptedDelay === null
    ? [path.join(ROOT, "app.py")]
    : [path.join(ROOT, "tests", "integration_server.py"), String(port), String(scriptedDelay)];
  const child = spawn(python(), args, { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if (await get(base + "/healthz") === 200) return { base, child, log: () => log }; }
    catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error("local server did not start: " + log);
}
export async function launchBrowser() {
  let pw;
  for (const c of ["playwright",
    path.join(home, "workspace/goals/coingecko-long-tail-hackathon-4-track/trading-premium-tracker/node_modules/playwright"),
    path.join(home, ".npm/_npx/e41f203b7505f1fb/node_modules/playwright")]) {
    try { pw = require(c); break; } catch { /* next */ }
  }
  const cache = path.join(home, ".cache/ms-playwright");
  let executablePath;
  for (const d of fs.readdirSync(cache).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse())
    for (const rel of ["chrome-linux64/chrome", "chrome-linux/chrome"])
      if (!executablePath && fs.existsSync(path.join(cache, d, rel))) executablePath = path.join(cache, d, rel);
  return pw.chromium.launch({ headless: true, executablePath,
    args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-proxy-server"] });
}
export function makeChecker() {
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push({ name, ok: !!ok });
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  };
  return { results, check,
    finish() {
      const failed = results.filter((r) => !r.ok);
      console.log(`\n${results.length - failed.length}/${results.length} passed`);
      return failed.length ? 1 : 0;
    } };
}
