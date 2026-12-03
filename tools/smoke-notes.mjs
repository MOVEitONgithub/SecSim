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

const NP = await js(`window.SECSIM_DATA.examples.examples.length`), NN = await js(`window.SECSIM_DATA.notes.notes.length`);
const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
check((await count(".level-badge, .level-heading, .projects-heading, .project-goal")) === 0, "no level tags, group headings or 'Projects' heading");
check(await js(`document.querySelectorAll('.create-row [data-project="new"], .create-row [data-note-new]').length === 2`), "New project and New note sit together");
check(await js(`getComputedStyle(document.querySelector('.create-row')).justifyContent === 'center'`), "create buttons are centred");
check(await js(`(() => { const r = document.querySelector('.create-row .project-card').getBoundingClientRect(); return r.width >= 180 && r.width <= 260; })()`), "create buttons are medium-sized");
check(await js(`document.querySelectorAll('.project-grid').length === 1`), "projects and notes share one grid");
check((await count('.project-grid [data-project]')) === NP && (await count('.project-grid [data-note]')) === NN, `${NP} project cards and ${NN} note cards`);
check(await js(`(() => { const t = [...document.querySelectorAll('.project-grid .project-tile')]; const first = t.findIndex(x => x.classList.contains('note-tile')); const lastProject = t.map(x => x.classList.contains('note-tile')).lastIndexOf(false); return first >= 0 && first < lastProject; })()`), "notes and projects are mixed (not grouped): a note appears before the last project");
check(await js(`(() => { const D = window.SECSIM_DATA; const when = {}; D.examples.examples.forEach(e => when[e.id] = e.created); D.notes.notes.forEach(n => when[n.id] = n.created);
  const ids = [...document.querySelectorAll('.project-grid [data-project], .project-grid [data-note]')].map(b => b.dataset.project || b.dataset.note); const ts = ids.map(i => Date.parse(when[i])); return ts.every((t, i) => i === 0 || ts[i - 1] <= t); })()`), "cards are in creation order, oldest first");
check(await js(`[...document.querySelectorAll('.project-grid .card-by')].every(b => b.textContent.startsWith('By SecSim (sample)'))`), "bundled items show 'By SecSim (sample)'");
check(await js(`[...document.querySelectorAll('.project-tile')].every(t => t.classList.contains('note-tile') ? !!t.querySelector('svg.card-icon path[d^="M16 5"]') && !t.querySelector('svg.card-icon rect') : !!t.querySelector('svg.card-icon rect') && !t.querySelector('svg.card-icon path[d^="M16 5"]'))`), "projects show a folder, notes show a book")
check(await js(`(document.querySelector('[data-project="easy-dental"]').title || '').startsWith('Learning goal')`), "learning goal kept as a hover tooltip");

// Search bar and type filter (between the create buttons and the grid).
check(await js(`!!document.querySelector('.create-row + .search-row #cardSearch') && !!document.querySelector('.search-row #cardFilter')`), "search bar and filter drop-down sit between the create buttons and the cards");
check(await js(`[...document.querySelectorAll('#cardFilter option')].map(o => o.textContent).join('|') === 'All items|Projects only|Notes only'`), "drop-down offers All, Projects and Notes");
const tiles = (kind) => js(`document.querySelectorAll('#cardGrid .project-tile${kind || ""}').length`);
const search = async (v) => { await js(`(() => { const i = document.getElementById('cardSearch'); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await sleep(120); };
const filter = async (v) => { await js(`(() => { const s = document.getElementById('cardFilter'); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await sleep(120); };
await filter("project");
check((await tiles()) === NP && (await tiles(".note-tile")) === 0, "Projects only: every project card, no notes");
await filter("note");
check((await tiles()) === NN && (await tiles(":not(.note-tile)")) === 0, "Notes only: every note card, no projects");
check(await js(`(() => {
  const grid = document.getElementById('cardGrid');
  const gridView = document.querySelector('[data-card-view="grid"]');
  const listView = document.querySelector('[data-card-view="list"]');
  const firstNote = grid.querySelector('[data-note]');
  if ([gridView, listView].some(button => !button.querySelector('svg') || button.textContent.trim())) return false;
  if (gridView.getAttribute('aria-pressed') !== 'true') return false;
  listView.querySelector('path').dispatchEvent(new MouseEvent('click', { bubbles: true }));
  if (listView.getAttribute('aria-pressed') !== 'true' || getComputedStyle(grid).gridTemplateColumns.includes(' ') ||
      grid.querySelector('[data-note]') !== firstNote || document.getElementById('cardFilter').value !== 'note') return false;
  gridView.click();
  return gridView.getAttribute('aria-pressed') === 'true' && !grid.classList.contains('list-view');
})()`), "Grid and List use icons, indicate selection, and keep the current filter and results");
await filter("all");
check((await tiles()) === NP + NN, "All items: every card");
await search("hairpin");
check(await js(`!!document.querySelector('#cardGrid [data-note="note-hairpin"]') && !!document.querySelector('#cardGrid [data-project="medium-remote"]') && !document.querySelector('#cardGrid [data-project="easy-dental"]')`), "search finds matching projects and notes by title and text");
check(await js(`document.activeElement.id === 'cardSearch' && document.getElementById('cardCount').textContent.startsWith('Showing ')`), "typing keeps the focus in the search box and shows a result count");
await filter("note");
check((await tiles()) > 0 && (await tiles(":not(.note-tile)")) === 0, "search and filter combine (hairpin, notes only)");
await filter("all"); await search("ESX-01 has 16 spare cores");
check(await js(`document.querySelectorAll('#cardGrid .project-tile').length === 1 && !!document.querySelector('#cardGrid [data-note="note-law-hardware"]')`), "search also looks inside the note text");
await search("northwind");
check(await js(`document.querySelectorAll('#cardGrid .project-tile').length === 1 && !!document.querySelector('#cardGrid [data-project="onprem"]')`), "search matches the company name");
await search("zzzzqq");
check(await js(`document.querySelectorAll('#cardGrid .project-tile').length === 0 && !!document.querySelector('#cardGrid .no-results')`), "no matches shows a friendly message");
await search("");
check((await tiles()) === NP + NN && await js(`document.getElementById('cardCount').textContent === ''`), "clearing the search brings every card back");
// Research notes (from the supplied PDFs): present, linked, cited, and honest about what is unconfirmed.
check(await js(`['note-airgap','note-hybrid-link','note-pk-bank-regs','note-nadra','note-asm-vs-xdr','note-licensing-snapshot','note-falcon-cortex-dlp','note-confirm-first','note-mfg-regs','note-mfg-incidents','note-mfg-fit'].every(id => !!document.querySelector('[data-note="' + id + '"]'))`), "the 11 research notes are on the page");
check(await js(`window.SECSIM_DATA.notes.notes.filter(n => /^note-(airgap|hybrid|pk|nadra|asm|licensing|falcon|confirm|mfg)/.test(n.id)).every(n => n.sources.length && n.sources.every(s => window.SECSIM_DATA.catalog.sources[s].kind === 'document'))`), "every research note cites the supplied document it came from");
await search("48-hour");
check(await js(`!!document.querySelector('#cardGrid [data-note="note-confirm-first"]')`), "the caveats note is searchable");
await js(`document.querySelector('[data-note="note-confirm-first"]').click(); true`); await sleep(200);
check(await js(`document.getElementById('noteSources').textContent.includes('Pakistani Bank') && document.getElementById('noteSources').textContent.includes('document') && !document.querySelector('#noteSources a')`), "a document source shows as plain text (no broken link)");
await js(`document.getElementById('noteCancel').click(); true`); await sleep(150);
await search("");

// Leave a narrow search active: creating a note must clear it so the new note is visible.
await filter("project"); await search("zzzzqq");

// Create a note.
await js(`document.querySelector('[data-note-new]').click(); true`); await sleep(200);
check(await js(`document.querySelector('.note-dialog').open`), "New note opens the editor");
check(await js(`!document.getElementById('notePreview').hidden && document.getElementById('noteBody').hidden && !document.getElementById('noteFormat')`), "New notes open in Markdown preview with no format dropdown");
check(await js(`(() => {
  const toggle = document.getElementById('noteViewToggle');
  const body = document.getElementById('noteBody');
  const preview = document.getElementById('notePreview');
  const frame = preview.getBoundingClientRect();
  toggle.click();
  const editorFrame = body.getBoundingClientRect();
  if (!preview.hidden || body.hidden || document.activeElement !== body || toggle.textContent !== 'Preview' ||
      frame.width !== editorFrame.width || frame.height !== editorFrame.height) return false;
  const paragraph = String.fromCharCode(10, 10);
  const image = '![Example diagram](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7)';
  const draft = '# Review' + paragraph + '**Line one** <span>Line two</span>' + paragraph + image;
  body.value = draft;
  toggle.click();
  if (preview.hidden || !body.hidden || toggle.textContent !== 'Edit') return false;
  if (preview.querySelector('h1')?.textContent !== 'Review' || !preview.querySelector('strong') ||
      preview.querySelector('img')?.alt !== 'Example diagram' ||
      preview.querySelector('span') || !preview.textContent.includes('<span>Line two</span>')) return false;
  toggle.click();
  const preserved = body.value === draft;
  toggle.click();
  return preserved;
})()`), "Edit and Preview share one panel and preserve the draft. Markdown renders headings, emphasis, and images, and keeps raw HTML as text");
await js(`document.getElementById('noteTitle').value='My test note'; document.getElementById('noteTags').value='test, demo';
  document.getElementById('noteProject').value='medium-law'; document.getElementById('noteForm').requestSubmit(); true`); await sleep(200);
check((await count('[data-note]')) === NN + 1, "saving adds the note card, even though a search was active");
check(await js(`document.getElementById('cardSearch').value === '' && document.getElementById('cardFilter').value === 'all'`), "creating a note clears the search and filter");
check(await js(`(() => { const t = [...document.querySelectorAll('.project-grid .project-tile')], l = t[t.length - 1]; return l.textContent.includes('My test note') && l.textContent.includes('Note · Medium 1'); })()`), "a new note is created last (oldest first), subtitle shows its linked project");
check(await js(`(() => { const t = [...document.querySelectorAll('.project-grid .project-tile')], l = t[t.length - 1]; return l.querySelector('.card-by').textContent.startsWith('By ' + window.APP_CONFIG.USER_NAME); })()`), "the new note shows who created it");

// Edit a sample note.
await js(`document.querySelector('[data-note="note-badges"]').click(); true`); await sleep(200);
check(await js(`!document.getElementById('notePreview').hidden && document.getElementById('notePreview').textContent.trim().length > 0`), "Bundled notes also open in Markdown preview");
await js(`document.getElementById('noteViewToggle').click(); document.getElementById('noteBody').value += ' My addition.'; document.getElementById('noteForm').requestSubmit(); true`); await sleep(200);
check(await js(`(JSON.parse(localStorage.getItem('secsim_notes_v1'))['note-badges'] || {}).body.includes('My addition.')`), "editing a sample note saves the edit");

// Projects: a new project is also created last, with its creator.
await js(`document.querySelector('[data-project="new"]').click(); document.getElementById('createProjectForm').requestSubmit(); true`); await sleep(300);
await js(`document.getElementById('projectsButton').click(); true`); await sleep(300);
check(await js(`(() => { const t = [...document.querySelectorAll('.project-grid .project-tile')], l = t[t.length - 1]; return l.querySelector('[data-project^="custom-"]') && l.querySelector('.card-by').textContent.startsWith('By ' + window.APP_CONFIG.USER_NAME); })()`), "a new project is created last and shows its creator");
await js(`document.querySelector('[data-note-new]').click(); true`); await sleep(200);
await js(`document.getElementById('noteTitle').value='Second note'; document.getElementById('noteForm').requestSubmit(); true`); await sleep(200);
check(await js(`(() => { const t = [...document.querySelectorAll('.project-grid .project-tile')].map(x => x.textContent); const a = t.findIndex(x => x.includes('My test note')), b = t.findIndex(x => x.includes('Second note')); return a < b && b === t.length - 1; })()`), "first created shows first, second created shows second");
// Delete: cancel first, then confirm.
await js(`document.querySelector('[data-note-delete="note-meeting"]').click(); true`); await sleep(150);
await js(`document.getElementById('noteDelNo').click(); true`); await sleep(150);
check((await count('[data-note="note-meeting"]')) === 1 && !(await js(`document.querySelector('.note-dialog').open`)), "Cancel keeps the note (and does not open the editor)");
await js(`document.querySelector('[data-note-delete="note-meeting"]').click(); true`); await sleep(150);
await js(`document.getElementById('noteDelYes').click(); true`); await sleep(150);
check((await count('[data-note="note-meeting"]')) === 0, "Confirm deletes the note");

// Persistence across a reload.
await js(`document.querySelector('[data-card-view="list"]').click(); true`);
await js(`(() => {
  const notes = JSON.parse(localStorage.getItem('secsim_notes_v1'));
  Object.values(notes).find(note => note?.title === 'My test note').format = 'plain';
  localStorage.setItem('secsim_notes_v1', JSON.stringify(notes));
  return true;
})()`);
await send("Page.reload"); await sleep(900);
await js(`document.getElementById('user').value='admin'; document.getElementById('pass').value='admin'; document.getElementById('loginForm').requestSubmit(); true`); await sleep(500);
check(await js(`document.querySelector('[data-card-view="list"]').getAttribute('aria-pressed') === 'true' && document.getElementById('cardGrid').classList.contains('list-view')`), "List view is remembered after reload");
await js(`document.querySelector('[data-card-view="grid"]').click(); true`);
check((await count('[data-note]')) === NN + 1 && (await count('[data-note="note-meeting"]')) === 0 && (await count('[data-project^="custom-"]')) === 1, "notes and the new project persist after reload (2 notes added, 1 deleted)");
check(await js(`(() => {
  [...document.querySelectorAll('[data-note]')].find(button => button.querySelector('strong')?.textContent === 'My test note').click();
  const preview = document.getElementById('notePreview');
  const retained = !preview.hidden && document.getElementById('noteBody').hidden &&
    preview.querySelector('h1')?.textContent === 'Review';
  document.getElementById('noteCancel').click();
  return retained;
})()`), "Notes saved with the old Plain text setting reopen in Markdown preview");
if (shotPath) {
  const m = await send("Page.getLayoutMetrics");
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1440, height: Math.min(Math.ceil(m.result.cssContentSize.height), 6000), scale: 1 } });
  writeFileSync(shotPath, Buffer.from(r.result.data, "base64"));
}
// Project details: owner and created-on can be edited by hand; the card and the order follow.
await js(`document.querySelector('[data-project="easy-cafe"]').click(); true`); await sleep(300);
check(await js(`document.querySelector('input[data-meta="createdBy"]').value === 'SecSim (sample)' && document.querySelector('input[data-meta="createdAt"]').value === '2026-12-03'`), "project details show the owner and created-on date");
await js(`(() => { const o = document.querySelector('input[data-meta="createdBy"]'), d = document.querySelector('input[data-meta="createdAt"]');
  o.value = 'Test Owner'; o.dispatchEvent(new Event('change', { bubbles: true })); d.value = '2020-01-15'; d.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await sleep(200);
await js(`document.getElementById('projectsButton').click(); true`); await sleep(300);
check(await js(`(() => { const first = document.querySelector('.project-grid .project-tile'); return !!first.querySelector('[data-project="easy-cafe"]') && first.querySelector('.card-by').textContent.includes('Test Owner') && first.querySelector('.card-by').textContent.includes('2020'); })()`), "edited owner and date show on the card, and the card moves to its new place in the order");
await js(`document.querySelector('[data-project="easy-cafe"]').click(); true`); await sleep(300);
await js(`(() => { const o = document.querySelector('input[data-meta="createdBy"]'); o.value = ''; o.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await sleep(150);
check(await js(`document.querySelector('input[data-meta="createdBy"]').value === window.APP_CONFIG.USER_NAME`), "clearing the owner falls back to your name");
await send("Page.reload"); await sleep(900);
await js(`document.getElementById('user').value='admin'; document.getElementById('pass').value='admin'; document.getElementById('loginForm').requestSubmit(); true`); await sleep(500);
check(await js(`document.querySelector('.project-grid .project-tile .card-by').textContent.includes('2020')`), "the edited date persists after a reload");
// Clear date: a pop-up asks first; Cancel keeps it; Confirm hides it on the card without moving the card.
await js(`document.querySelector('[data-project="easy-cafe"]').click(); true`); await sleep(300);
await js(`document.querySelector('[data-clear-date]').click(); true`); await sleep(200);
check(await js(`document.getElementById('clearDateDialog').open`), "Clear date opens a confirmation pop-up first");
await js(`document.getElementById('clearDateNo').click(); true`); await sleep(150);
check(await js(`!document.getElementById('clearDateDialog').open && document.querySelector('input[data-meta="createdAt"]').value === '2020-01-15'`), "Cancel keeps the date");
await js(`document.querySelector('[data-clear-date]').click(); true`); await sleep(200);
await js(`document.getElementById('clearDateYes').click(); true`); await sleep(250);
check(await js(`document.querySelector('input[data-meta="createdAt"]').value === '' && document.querySelector('[data-clear-date]').disabled`), "Confirm empties the date field and disables the button");
await js(`document.getElementById('projectsButton').click(); true`); await sleep(300);
check(await js(`(() => { const first = document.querySelector('.project-grid .project-tile'); const by = first.querySelector('.card-by').textContent; return !!first.querySelector('[data-project="easy-cafe"]') && by.startsWith('By ') && !/\d{4}/.test(by); })()`), "the card shows only the owner (no date) and keeps its place");
await send("Page.reload"); await sleep(900);
await js(`document.getElementById('user').value='admin'; document.getElementById('pass').value='admin'; document.getElementById('loginForm').requestSubmit(); true`); await sleep(500);
check(await js(`(() => { const first = document.querySelector('.project-grid .project-tile'); return !!first.querySelector('[data-project="easy-cafe"]') && !/\d{4}/.test(first.querySelector('.card-by').textContent); })()`), "the cleared date stays cleared after a reload, even for a bundled project");
await js(`document.querySelector('[data-project="easy-cafe"]').click(); true`); await sleep(300);
await js(`(() => { const d = document.querySelector('input[data-meta="createdAt"]'); d.value = '2021-03-09'; d.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await sleep(250);
check(await js(`document.querySelector('input[data-meta="createdAt"]').value === '2021-03-09' && !document.querySelector('[data-clear-date]').disabled`), "picking a date again brings it back");
await js(`document.getElementById('projectsButton').click(); true`); await sleep(300);

// The editor's Open project button opens the linked project.
await js(`document.querySelector('[data-note="note-law-hardware"]').click(); true`); await sleep(200);
await js(`document.getElementById('noteOpenProject').click(); true`); await sleep(400);
check(await js(`!document.getElementById('workspace').classList.contains('hidden') && document.getElementById('projectHeading').textContent.includes('Law')`), "Open project in the note editor opens the linked project");

// Notes: owner, created-on and Clear date work like they do for projects.
await js(`document.getElementById('projectsButton').click(); true`); await sleep(300);
await js(`document.querySelector('[data-note-new]').click(); true`); await sleep(200);
check(await js(`document.getElementById('noteOwner').value === window.APP_CONFIG.USER_NAME && /^\\d{4}-\\d{2}-\\d{2}$/.test(document.getElementById('noteDate').value)`), "a new note starts with you as owner and today's date");
await js(`document.getElementById('noteCancel').click(); true`); await sleep(150);
await js(`document.querySelector('[data-note="note-badges"]').click(); true`); await sleep(200);
check(await js(`document.getElementById('noteOwner').value === 'SecSim (sample)' && document.getElementById('noteDate').value === '2026-12-03'`), "the note editor shows the owner and created-on date");
await js(`(() => { const o = document.getElementById('noteOwner'), d = document.getElementById('noteDate'); o.value = 'Note Owner'; d.value = '2018-03-03'; d.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('noteForm').requestSubmit(); return true; })()`); await sleep(250);
check(await js(`(() => { const first = document.querySelector('.project-grid .project-tile'); const by = first.querySelector('.card-by').textContent; return !!first.querySelector('[data-note="note-badges"]') && by.includes('Note Owner') && by.includes('2018'); })()`), "edited owner and date show on the note card, which moves to its new place");
await js(`document.querySelector('[data-note="note-badges"]').click(); true`); await sleep(200);
await js(`document.getElementById('noteClearDate').click(); true`); await sleep(200);
check(await js(`document.querySelectorAll('dialog[open]').length === 2`), "Clear date opens a confirmation pop-up first");
await js(`document.getElementById('noteClearNo').click(); true`); await sleep(150);
check(await js(`document.getElementById('noteDate').value === '2018-03-03'`), "Cancel keeps the date");
await js(`document.getElementById('noteClearDate').click(); true`); await sleep(200);
await js(`document.getElementById('noteClearYes').click(); true`); await sleep(200);
check(await js(`document.getElementById('noteDate').value === '' && document.getElementById('noteClearDate').disabled && !document.getElementById('noteDateHint').hidden`), "Confirm empties the date and disables the button");
await js(`document.getElementById('noteForm').requestSubmit(); true`); await sleep(250);
check(await js(`(() => { const first = document.querySelector('.project-grid .project-tile'); const by = first.querySelector('.card-by').textContent; return !!first.querySelector('[data-note="note-badges"]') && by.includes('Note Owner') && !/\\d{4}/.test(by); })()`), "after saving, the note card shows only the owner and keeps its place");
await send("Page.reload"); await sleep(900);
await js(`document.getElementById('user').value='admin'; document.getElementById('pass').value='admin'; document.getElementById('loginForm').requestSubmit(); true`); await sleep(500);
check(await js(`(() => { const first = document.querySelector('.project-grid .project-tile'); return !!first.querySelector('[data-note="note-badges"]') && !/\\d{4}/.test(first.querySelector('.card-by').textContent); })()`), "the cleared note date stays cleared after a reload");
await js(`document.querySelector('[data-note="note-badges"]').click(); true`); await sleep(200);
await js(`(() => { const d = document.getElementById('noteDate'); d.value = '2022-07-01'; d.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
check(await js(`!document.getElementById('noteClearDate').disabled && document.getElementById('noteDateHint').hidden`), "picking a date again re-enables Clear date");
await js(`document.getElementById('noteCancel').click(); true`); await sleep(150);

check(errors.length === 0, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
ws.close(); browser.kill();
console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll projects-page and notes checks passed.");
process.exit(failed ? 1 : 0);
