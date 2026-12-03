// Browser test for the AI project assistant, at zero API cost: the AI replies are mocked in the
// page, so no OpenAI call is made. Checks that the icon shows only on the Projects page, that
// Cancel changes nothing, and that confirmed create / modify / delete really happen.
// Usage: node tools/smoke-chat.mjs   (needs Chrome or Edge; set CHROME=... to override)
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8799, DBG = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean).find((p) => existsSync(p));
if (!exe) { console.error("No Chrome/Edge found; set CHROME=..."); process.exit(2); }

const server = spawn(process.execPath, [join(root, "tools/serve.mjs")], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
const browser = spawn(exe, ["--headless=new", `--remote-debugging-port=${DBG}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "secsim-chat-"))}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
let targets;
for (let i = 0; i < 50 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(), errors = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) errors.push(r.result.exceptionDetails.exception?.description); return r.result.result?.value; };
let failed = 0;
const check = (cond, msg) => { console.log((cond ? "  ok   " : "  FAIL ") + msg); if (!cond) failed++; };

await send("Runtime.enable"); await send("Page.enable");
for (let i = 0; i < 30; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch { await sleep(200); } }
await send("Page.navigate", { url: `http://127.0.0.1:${PORT}/index.html` });
await sleep(900);
await js(`localStorage.clear(); sessionStorage.clear(); document.getElementById('user').value='admin'; document.getElementById('pass').value='admin'; document.getElementById('loginForm').requestSubmit(); true`);
await sleep(400);

// Mock the two assistant endpoints; everything else uses the real fetch.
await js(`(() => {
  const real = window.fetch; window.__replies = [];
  window.fetch = (url, opts) => {
    if (String(url).endsWith('api/chat/status')) return Promise.resolve(new Response(JSON.stringify({ enabled: true, model: 'mock' })));
    if (String(url).endsWith('api/chat')) return Promise.resolve(new Response(JSON.stringify({ result: window.__replies.shift(), usage: { prompt_tokens: 900, completion_tokens: 120 } })));
    return real(url, opts);
  };
  return true; })()`);
const cards = () => js(`document.querySelectorAll('#projectCards [data-project]:not([data-project="new"])').length`);
const say = async (text, reply) => {
  await js(`window.__replies.push(${JSON.stringify(reply)}); document.getElementById('chatInput').value = ${JSON.stringify(text)}; document.getElementById('chatForm').requestSubmit(); true`);
  await sleep(500);
};
const project = { projectName: "Harbor Bank", company: "Harbor Bank (fictional)", description: "Small bank.", zones: { dmz: true, internal: true, cloud: false },
  servers: [{ name: "WEB-01", role: "Web", zone: "dmz", cpu: 4, ramGB: 8, diskGB: 200, os: "Ubuntu 22.04" }], network: [{ name: "Edge firewall", type: "firewall", zone: "perimeter" }],
  tools: [{ name: "AV", category: "antivirus" }], products: ["cs-falcon", "not-a-product"] };

check(await js(`!document.getElementById('chatFab').hidden`), "chat icon visible on the Projects page");
await js(`document.getElementById('chatFab').click(); true`); await sleep(300);
check(await js(`!document.getElementById('chatPanel').hidden`), "clicking the icon opens the chat panel");
const before = await cards();

await say("create harbor bank", { reply: "Proposed.", action: { type: "create", projectId: null, project, ops: null } });
check(await js(`document.getElementById('chatConfirm').open`), "create: confirmation pop-up opens");
check(await js(`document.getElementById('chatConfirmWarn').textContent.includes('not-a-product')`), "create: unknown product is flagged, not added");
await js(`document.getElementById('chatCancel').click(); true`); await sleep(200);
check((await cards()) === before, "create: Cancel leaves the projects unchanged");

await say("create harbor bank", { reply: "Proposed.", action: { type: "create", projectId: null, project, ops: null } });
await js(`document.getElementById('chatOk').click(); true`); await sleep(300);
check((await cards()) === before + 1, "create: Confirm adds the project card");
const newId = await js(`[...document.querySelectorAll('#projectCards [data-project]')].map(b => b.dataset.project).find(p => p.startsWith('custom-'))`);
check(await js(`JSON.parse(localStorage.getItem('secsim_projects_v1'))['${newId}'].proposed.products.join()`) === "cs-falcon", "create: only catalog products are saved");

await say("rename it", { reply: "Proposed.", action: { type: "modify", projectId: newId, project: null, ops: [
  { op: "set_name", text: "Harbor Bank HQ", flag: null, server: null, device: null, tool: null },
  { op: "add_server", text: null, flag: null, server: { name: "DC-01", role: "Active Directory", zone: "internal", cpu: 4, ramGB: 16, diskGB: 200, os: "Windows Server 2022" }, device: null, tool: null },
  { op: "remove_server", text: "NOPE-99", flag: null, server: null, device: null, tool: null }] } });
check(await js(`document.getElementById('chatConfirmList').textContent.includes('Rename')`), "modify: pop-up lists the changes");
check(await js(`document.getElementById('chatConfirmWarn').textContent.includes('NOPE-99')`), "modify: impossible change is reported as a warning");
await js(`document.getElementById('chatOk').click(); true`); await sleep(300);
check(await js(`document.getElementById('projectCards').textContent.includes('Harbor Bank HQ')`), "modify: Confirm renames the project");
check(await js(`JSON.parse(localStorage.getItem('secsim_projects_v1'))['${newId}'].customer.servers.length`) === 2, "modify: server added");

await say("delete it", { reply: "Proposed.", action: { type: "delete", projectId: newId, project: null, ops: null } });
check(await js(`document.getElementById('chatOk').textContent`) === "Delete project", "delete: pop-up asks before deleting");
await js(`document.getElementById('chatOk').click(); true`); await sleep(300);
check((await cards()) === before, "delete: Confirm removes the project");

await js(`document.querySelector('#projectCards [data-project="onprem"]').click(); true`); await sleep(400);
check(await js(`document.getElementById('chatFab').hidden && document.getElementById('chatPanel').hidden`), "chat icon and panel hidden inside a project");

check(errors.length === 0, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
ws.close(); browser.kill(); server.kill();
console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll chat checks passed.");
process.exit(failed ? 1 : 0);
