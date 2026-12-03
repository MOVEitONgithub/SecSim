// Optional browser smoke test (no npm dependencies). Drives headless Chrome or Edge via the
// DevTools protocol: logs in, visits every tab for every example, plays every scenario,
// reports JavaScript errors and saves screenshots.
// Usage: node tools/smoke-browser.mjs <screenshot-dir>   (set CHROME=/path/to/browser to override)
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const quick = process.argv.includes("--quick");
const out = process.argv.filter((a) => !a.startsWith("--"))[2] || join(tmpdir(), "secsim-shots");
mkdirSync(out, { recursive: true });
const candidates = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
const exe = candidates.find((p) => existsSync(p));
if (!exe) { console.error("No Chrome/Edge found; set CHROME=..."); process.exit(2); }

const port = 9333;
const proc = spawn(exe, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "secsim-prof-"))}`, "--no-first-run", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const errors = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value || a.description).join(" "));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) errors.push(r.result.exceptionDetails.exception?.description); return r.result.result?.value; };
async function shot(name) {
  const m = await send("Page.getLayoutMetrics");
  const h = Math.ceil(m.result.cssContentSize.height);
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1440, height: Math.min(h, 6000), scale: 1 } });
  writeFileSync(join(out, name + ".png"), Buffer.from(r.result.data, "base64"));
}

await send("Runtime.enable"); await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: pathToFileURL(join(root, "index.html")).href });
await sleep(800);
await shot("00-login");
await evalJs(`localStorage.clear(); sessionStorage.clear(); document.getElementById('user').value='admin'; document.getElementById('pass').value='admin'; document.getElementById('loginForm').requestSubmit(); true`);
await sleep(400);
const examples = await evalJs(`Array.from(document.querySelectorAll('[data-project]')).map(b => b.dataset.project).filter(id => id !== 'new')`);
const exampleCount = await evalJs(`window.SECSIM_DATA.examples.examples.length`);
if (examples.length !== exampleCount) errors.push(`Expected ${exampleCount} example project cards after login, found ${examples.length}`);
await shot("01-projects");
const saved = await evalJs(`(() => {
  document.querySelector('[data-project="new"]').click();
  const dialog = document.getElementById('createProjectDialog');
  if (!dialog.open) return false;
  document.getElementById('cancelCreateProject').click();
  if (dialog.open || document.querySelector('[data-project="custom-1"]')) return false;
  document.querySelector('[data-project="new"]').click();
  const form = document.getElementById('createProjectForm');
  form.elements.projectName.value = 'Smoke test project';
  form.requestSubmit();
  if (dialog.open || document.getElementById('eventTitle').textContent !== 'Project created') return false;
  const field = document.querySelector('[data-path="company"]');
  if (!field || field.closest('.hidden')) return false;
  field.value = 'Smoke test project';
  field.dispatchEvent(new Event('change', { bubbles: true }));
  document.getElementById('saveProject').click();
  document.getElementById('projectsButton').click();
  return document.querySelector('[data-project="custom-1"]').textContent.includes(field.value) &&
    JSON.parse(localStorage.getItem('secsim_projects_v1'))['custom-1'].customer.company === field.value;
})()`);
if (!saved) errors.push("New project did not open on Customer requirements and save independently");

const report = [];
for (const ex of examples) {
  await evalJs(`document.getElementById('projectsButton').click(); document.querySelector('[data-project="${ex}"]').click()`);
  await sleep(200);
  for (const tab of ["customer", "products", "diagrams", "hardware", "sources"]) {
    await evalJs(`document.querySelector('[data-tab="${tab}"]').click()`);
    await sleep(250);
    if (ex === examples[0] && tab === "diagrams") {
      const columns = () => evalJs(`getComputedStyle(document.querySelector('#tab-diagrams .lanes')).gridTemplateColumns.split(' ').length`);
      if (await columns() !== 2) errors.push("Diagrams should display side by side on a wide screen");
      await send("Emulation.setDeviceMetricsOverride", { width: 900, height: 900, deviceScaleFactor: 1, mobile: false });
      if (await columns() !== 1) errors.push("Diagrams should stack on a narrow screen");
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    }
    if (ex === examples[0] || tab === "diagrams" || tab === "hardware") await shot(`${ex}-${tab}`);
  }
  await evalJs(`document.querySelector('[data-tab="paths"]').click()`);
  await sleep(300);
  const hp = await evalJs(`[document.querySelectorAll('.flow-card').length, document.querySelectorAll('.hop.hairpin').length, document.querySelectorAll('#tab-paths table.t tbody tr').length]`);
  report.push(`${ex}/paths: flows=${hp[0]} hairpin-marks=${hp[1]} table-rows=${hp[2]}`);
  await evalJs(`document.getElementById('flowSel').value = document.querySelector('.flow-card .hop.hairpin') ? document.querySelector('.hop.hairpin').closest('.flow-card').querySelector('[data-animflow]').dataset.animflow : document.getElementById('flowSel').value; document.getElementById('flowSel').dispatchEvent(new Event('change', {bubbles:true})); document.getElementById('flowPlay').click()`);
  await sleep(7000);
  await shot(`${ex}-paths`);
  await evalJs(`document.querySelector('[data-tab="attack"]').click()`);
  await sleep(200);
  const scen = await evalJs(`Array.from(document.querySelectorAll('[data-scen]')).map(b=>b.dataset.scen)`);
  for (const s of quick ? scen.slice(0, 1) : scen) {
    await evalJs(`document.querySelector('[data-scen="${s}"]').click()`);
    await sleep(100);
    await evalJs(`document.getElementById('play').click()`);
    await sleep(400 + 5 * 1700 + 1200);
    const v = await evalJs(`[document.querySelector('#current-verdict').innerText, document.querySelector('#proposed-verdict').innerText, document.querySelectorAll('.o-blocked,.o-detected,.o-partial,.o-missed').length]`);
    report.push(`${ex}/${s}: marks=${v[2]}\n   current : ${v[0].replace(/\n/g, " ")}\n   proposed: ${v[1].replace(/\n/g, " | ")}`);
    if (s === "phishing" || (ex === "hybrid" && s === "ransomware") || (ex === "cloud" && s === "exfil")) await shot(`${ex}-attack-${s}`);
  }
}
console.log(report.join("\n"));
console.log(errors.length ? "\nJS ERRORS:\n - " + errors.join("\n - ") : "\nNo JavaScript errors.");
console.log("Screenshots in " + out);
ws.close(); proc.kill();
process.exit(errors.length ? 1 : 0);
