// Browser test for the Projects page: learning-level groups and the Notes feature.
// Usage: node tools/smoke-notes.mjs [screenshot.png]   (needs Chrome or Edge; set CHROME=... to override)
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shotPath = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean).find((p) => existsSync(p));
if (!exe) { console.error("No Chrome/Edge found; set CHROME=..."); process.exit(2); }
const DBG = 9335;
const browser = spawn(exe, ["--headless=new", `--remote-debugging-port=${DBG}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "secsim-notes-"))}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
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
const url = pathToFileURL(join(root, "index.html")).href;

await send("Runtime.enable"); await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url }); await sleep(800);
const login = `localStorage.clear(); sessionStorage.clear(); document.getElementById('user').value='admin'; document.getElementById('pass').value='admin'; document.getElementById('loginForm').requestSubmit(); true`;
await js(login); await sleep(500);

const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
check((await count(".level-badge, .level-heading, .projects-heading, .project-goal")) === 0, "no level tags, group headings or 'Projects' heading");
check(await js(`document.querySelectorAll('.create-row [data-project="new"], .create-row [data-note-new]').length === 2`), "New project and New note sit together");
check(await js(`getComputedStyle(document.querySelector('.create-row')).justifyContent === 'center'`), "create buttons are centred");
check(await js(`(() => { const r = document.querySelector('.create-row .project-card').getBoundingClientRect(); return r.width >= 180 && r.width <= 260; })()`), "create buttons are medium-sized");
check(await js(`document.querySelectorAll('.project-grid').length === 1`), "projects and notes share one grid");
check((await count('.project-grid [data-project]')) === 13 && (await count('.project-grid [data-note]')) === 8, "13 project cards and 8 note cards");
check(await js(`(() => { const t = [...document.querySelectorAll('.project-grid .project-tile')]; return t.slice(-8).every(x => x.classList.contains('note-tile')); })()`), "note cards follow the project cards");
check(await js(`[...document.querySelectorAll('.project-grid .project-card')].every(c => c.querySelectorAll('svg.card-icon').length === 1 && getComputedStyle(c, '::before').content === 'none')`), "every card has exactly one icon (no stray folder behind the book)");
check(await js(`[...document.querySelectorAll('.project-tile')].every(t => t.classList.contains('note-tile') ? !!t.querySelector('svg.card-icon path[d^="M16 5"]') && !t.querySelector('svg.card-icon rect') : !!t.querySelector('svg.card-icon rect') && !t.querySelector('svg.card-icon path[d^="M16 5"]'))`), "projects show a folder, notes show a book")
check(await js(`(document.querySelector('[data-project="easy-dental"]').title || '').startsWith('Learning goal')`), "learning goal kept as a hover tooltip");

// Create a note.
await js(`document.querySelector('[data-note-new]').click(); true`); await sleep(200);
check(await js(`document.querySelector('.note-dialog').open`), "New note opens the editor");
await js(`document.getElementById('noteTitle').value='My test note'; document.getElementById('noteBody').value='Line one Line two'; document.getElementById('noteTags').value='test, demo';
  document.getElementById('noteProject').value='medium-law'; document.getElementById('noteForm').requestSubmit(); true`); await sleep(200);
check((await count('[data-note]')) === 9, "saving adds the note card");
check(await js(`document.querySelector('.note-tile').textContent.includes('My test note') && document.querySelector('.note-tile').textContent.includes('Note · Medium 1')`), "newest note first, subtitle shows its linked project");

// Edit a sample note.
await js(`document.querySelector('[data-note="note-badges"]').click(); true`); await sleep(200);
await js(`document.getElementById('noteBody').value += ' My addition.'; document.getElementById('noteForm').requestSubmit(); true`); await sleep(200);
check(await js(`(JSON.parse(localStorage.getItem('secsim_notes_v1'))['note-badges'] || {}).body.includes('My addition.')`), "editing a sample note saves the edit");

// Delete: cancel first, then confirm.
await js(`document.querySelector('[data-note-delete="note-meeting"]').click(); true`); await sleep(150);
await js(`document.getElementById('noteDelNo').click(); true`); await sleep(150);
check((await count('[data-note="note-meeting"]')) === 1 && !(await js(`document.querySelector('.note-dialog').open`)), "Cancel keeps the note (and does not open the editor)");
await js(`document.querySelector('[data-note-delete="note-meeting"]').click(); true`); await sleep(150);
await js(`document.getElementById('noteDelYes').click(); true`); await sleep(150);
check((await count('[data-note="note-meeting"]')) === 0, "Confirm deletes the note");

// Persistence across a reload.
await send("Page.reload"); await sleep(900);
await js(`document.getElementById('user').value='admin'; document.getElementById('pass').value='admin'; document.getElementById('loginForm').requestSubmit(); true`); await sleep(500);
check((await count('[data-note]')) === 8 && (await count('[data-note="note-meeting"]')) === 0, "notes persist after reload (1 added, 1 deleted)");
if (shotPath) {
  const m = await send("Page.getLayoutMetrics");
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1440, height: Math.min(Math.ceil(m.result.cssContentSize.height), 6000), scale: 1 } });
  writeFileSync(shotPath, Buffer.from(r.result.data, "base64"));
}
// The editor's Open project button opens the linked project.
await js(`document.querySelector('[data-note="note-law-hardware"]').click(); true`); await sleep(200);
await js(`document.getElementById('noteOpenProject').click(); true`); await sleep(400);
check(await js(`!document.getElementById('workspace').classList.contains('hidden') && document.getElementById('projectHeading').textContent.includes('Law')`), "Open project in the note editor opens the linked project");

check(errors.length === 0, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
ws.close(); browser.kill();
console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll projects-page and notes checks passed.");
process.exit(failed ? 1 : 0);
