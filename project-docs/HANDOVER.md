# SecSim: Handover for the next model or session

_Last updated: 2026-12-03, simple card grid, creators, creation order, editable owner and date, clear date (projects and notes), search and filter. Read this, then `PROJECT_STATUS.md`._

## Purpose and owner preferences
SecSim is an open-source security architecture simulator for teaching and client presentations, built by a security consultant who is a former teacher. It covers Forcepoint, Palo Alto Networks and CrowdStrike products.

The owner's priorities:
1. **Accuracy first, zero fiction.**
2. A teaching tone: explain the why.
3. An open-source, client-presentable UI.
4. Economy: small edits and no re-research.

The owner's `APP_NAME` in `config.js` is currently "SecSim by MAAU" (they set it). Don't change it.

## Architecture and file map
Plain HTML/CSS/JS, no build step for the app, no backend; runs from `file://` or GitHub Pages.

| File | What it does |
|---|---|
| `index.html` | Page shell: login, project picker, workspace tabs, and footer notices. |
| `config.js` | `APP_NAME`, `USER_NAME`, `LOGIN_USER`, `LOGIN_PASSWORD` (demo gate, not security). |
| `css/styles.css` | Light and dark theme tokens, outcome colors, and the deployment topology palette. |
| `js/model.js` | **Pure logic, no DOM.** `selectedComps`, `laneControls`, `evaluate` (attack), `compare` (verdict text), `hardwareCheck`, `blockModel` (delegates to `logicalModel` when `customer.logical` has blocks), `logicalModel`, `deployModel` (graph: items with `parent` links), `netParams`, `trafficAnalysis` (paths, hairpins, metrics, bypasses, pinning). UMD: `window.SecSimModel` or `module.exports`. |
| `js/diagrams.js` | `SecSimDiagrams.render(container, model, {uid})` renders SVG block diagrams or icon-based deployment topologies and returns a controller with `where`, `moveTo`, `mark`, `markZone` and `reset` for animation. |
| `js/report.js` | Builds paginated reports from a snapshot of the active project, using the model and SVG renderers. `js/vendor/` contains pinned jsPDF 4.2.0 and PptxGenJS 4.0.1 bundles and licenses for offline downloads. |
| `js/app.js` | Login, state (`secsim_state_v1`), appearance preference (`secsim_theme`), eight tab renderers (including `renderExport`), and the attack and path animation timelines. |
| `data/catalog.json` | **Source of truth** for products, components, hardware, ports, capabilities, sources, generic categories and scenarios. |
| `data/examples.json` | 13 fictional projects: 9 learning projects (`easy-*`, `medium-*`, `hard-*`, `complex-*`, with `level` and `goal`) and 4 case studies (`onprem`, `hybrid`, `cloud`, `channels`, with `level: "case"`). |
| `data/notes.json` | 19 sample notes (8 learning + 11 research notes) `{id,title,body,tags,project,sources}`, bundled into `data/bundle.js`. |
| `js/notes.js` | Notes on the Projects page: storage (`secsim_notes_v1`), cards, editor dialog, delete confirmation. API: `SecSimNotes.attach({container, projects, openProject})`. |
| `data/bundle.js` | GENERATED from the two JSON files; never edit by hand. |
| `tools/build-data.mjs` | Validates the JSON and writes the bundle. |
| `tools/test-model.mjs` | Runs examples × scenarios plus the hardware check, with assertions. |
| `tools/smoke-browser.mjs` | Headless Chrome/Edge via CDP (Node WebSocket, no deps): logs in, visits every tab and scenario, saves screenshots, fails on JS errors. |

## Data model and conventions
- **Fact object:** `{ text|value, status: VERIFIED|PARTIAL|UNVERIFIED, sources: [sourceId], note }`. VERIFIED requires at least one source. PARTIAL and UNVERIFIED hardware requires a `note`. Sources live in `catalog.sources[id] = {title, url, accessed}`.
- **Product:** `{id, vendor, name, formerly?, depth: deep|block, description, deploymentModes, components[], ports[], capabilities[]}`.
- **Component:** `{id, name, placement: onprem|cloud|endpoint|appliance, zone: perimeter|internal|cloud|endpoint, optional?, role, hw?, colocate?}`.
  - `hw = {min:{cpu,ramGB,diskGB}, rec:{...}, os:[platform strings], status, sources, note}`. Unknown numbers are `null`.
  - `colocate = {allowed:[compId], forbidden:[compId], ...fact}`.
- **Capability:** `{cap, component: id|[ids], outcome: blocked|detected, status, sources, note, requires?: {toolCategories:[...], text}}`.
  - Capability names used by scenarios: `email-filter`, `url-block-phishing`, `file-sandbox`, `endpoint-malware-prevent`, `edr-detect`, `log-correlation`, `usb-control`, `dlp-endpoint`, `dlp-web-upload`, `dlp-email`, `saas-control`, `saas-discover`, `credential-abuse`, `ztna-private-app`, `segmentation`, `lateral-movement-detect`.
  - `email-attachment-analysis` exists in the catalog but is not used by any step.
- **genericControls:** the customer's current-tool categories, with ASSUMED caps whose outcome is `blocked|detected|partial`.
- **Scenario:** `{id, name, summary, mode?: "channels", steps:[{id, label, zone, caps:[...], missNote, bypass?: {toolCategory, caps, text}}]}`.
- **Evaluation rules:**
  - Best provider per step: blocked > detected > partial, ties broken by verification status.
  - Chain mode: a block stops the attack.
  - Channels mode: every step is independent.
  - Proposed lane = current tools (minus `retired`) + selected product capabilities. UNVERIFIED capabilities are skipped unless `state.includeUnverified`.
- **catalog.network** (Step 3):
  - `concepts` (sourced facts: hairpin, local egress, pinning, exclusion effect);
  - `params` (ASSUMED inputs with defaults: VPN mode, decryption switches, SmartEdge mode and private exclusion, segment RTTs, per-device and per-inspection ms). The user can override them in `state.net`;
  - `inspection[componentId]` (which proposed components decrypt TLS, with sources);
  - `tlsSensitive[]` (pinned or decryption-sensitive clients: `pins` and `action` facts, `component` or `generic`);
  - `bypass[id]` (texts for bypass statements; status may be `MODEL` = SecSim's own reasoning, which must not cite sources).
- **trafficAnalysis(state, cat, lane)** returns `{params, flows[], points[], bypasses[], pinning[]}`.
  - Each flow is `{id, label, path:[node], hops, latency, inspections, hairpin?, notes[], unreachable?}`. Path nodes carry `{id (diagram id), label, site, zone, kind, rtt, inspect?, turn?}`.
  - Hairpins are annotated by the routing rules, and a safety-net check catches any site that is left and re-entered.
  - Flow ids: `office-saas`, `office-dc`, `office-cloud`, `remote-saas`, `remote-dc`, `remote-cloud`.
- **customer.logical** (block diagram, Step 4):
  - Shape: `{title?, columns:[{key,label,tone}], zoneMap:{physicalZone: columnKey}, rows:[label], blocks:[{id,label,col,row,slot?,refs?,gap?:{text,caps[],advice?,adviceSources?}}], links:[[fromId,toId]], caption?}`.
  - `refs` are diagram ids the block stands for (`srv-NAME`, `tool-N`, `endpoints`, `internet`, `remote-users`, `net-NAME`, `net-pN`). The controller uses them as aliases, so attack and path animations land on the block.
  - `zoneMap` sends zone fallbacks to a column.
  - Gap rule: closed in the proposed lane only if a *proposed* control (from `laneControls`) provides one of `gap.caps`. Current tools never close a gap, because gaps are by definition not covered today.
  - `null` means the user removed the layout on purpose. `undefined` on an example project means adopt the example's layout once.
- **Cabling fields:** `network[].uplink` (device name or "Internet"), `servers[].switch`, `tools[].host` (server or device name).
  - `deployModel` returns `{deploy, graph, items:[{id,label,sub,kind,zone,parent,inferred?,dashed?,linkLabel?,chips}], bands}`.
  - Missing fields get defaults: router → Internet; firewall → router; first internal switch → firewall; other internal switches → first internal switch; servers → first switch in their zone; endpoints → a switch named "access", else the first internal switch. Defaults are flagged `inferred` and drawn dotted.
- **Generated IDs:** diagram node IDs are `comp-<id>`, `tool-<index>`, `srv-<name>`, `net-p<i>`, `internet`, `endpoints` and `remote-users` (drawn when `remoteUsers` is true). The animation targets `provider.nodeId`, falling back to the zone.

## Exact state
- **Learning path and notes (2026-12-03):**
  - `showProjects()` calls `renderCards()`: a centred create row (New project, New note), then ONE `.project-grid` with project and note cards mixed, sorted by creation time ascending. No headings, groups or level badges (removed on purpose; `level` and `goal` stay in the data, and the goal is the card tooltip).
  - **Creation time and author:** bundled items carry `created` (ISO) and `createdBy` ("SecSim (sample)") in `examples.json` and `notes.json`; the validator requires both and rejects a `created` in the future (otherwise a user's new items would sort before them). User projects store `createdAt` and `createdBy` at the root of the project state (`USER_NAME`), set in `openProject("new")`. User notes store `created` and `createdBy`, never changed by edits. Older saved items without these are stamped on first display (projects) or fall back to `updated` and the current user (notes).
  - **Editing owner and date:** Project details has `input[data-meta="createdBy"]` and `input[data-meta="createdAt"]` (type=date). They write `state.createdBy` and `state.createdAt` (project root, not `customer`). `withDay()` keeps the time of day when the date changes; a blank owner falls back to `USER`. `stateFromExample` seeds both from the example; `openProject` fills them for older saves. Notes have the same controls (below).
  - **Clear date:** the **Clear date** button (`data-clear-date`) opens `#clearDateDialog`; on confirm, `state.sortAt = state.createdAt; state.createdAt = ""`. `sortAt` is a hidden sort key so the card keeps its place; cards show a date only when `createdAt` is set. Every fallback that fills a missing date (`openProject`, the older-save stamping in `renderCards`, the example fallback) must test `createdAt === undefined && !sortAt`, never plain falsiness, or a cleared date comes back. Picking a date again deletes `sortAt`.
  - **Notes: owner, date and Clear date:** the note editor has `#noteOwner`, `#noteDate` (type=date) and `#noteClearDate`, which opens a stacked confirmation dialog (`clearDlg` in `notes.js`). The edits apply when the note is saved (Cancel discards them), unlike projects, which save immediately. A note stores `created` (ISO, or `""` when cleared), `createdBy` and, when cleared, a hidden `sortAt`. `created === undefined` means an older note: the card then shows its `updated` time. Cards sort by `created || sortAt || updated`. An unchanged day keeps the exact stored timestamp; a new day keeps the time of day.
  - **Search and filter:** `renderCards()` stores `cardItems` (`{type: "project"|"note", text (lower-cased searchable string), t, html}`) and writes the toolbar plus an empty `#cardGrid`; `applyCardFilter()` fills the grid. Typing only re-renders the grid (focus stays in `#cardSearch`); state lives in `cardQuery` and `cardType`. Notes supply `type` and `text` from `SecSimNotes.cards()`. `host.resetFilter()` runs when a note is created, and the project-creation handler resets too, so a new item is never hidden by an old search. Add any new searchable field to the `searchText([...])` call for projects or the `text` for notes.
  - **Document sources:** `catalog.sources` entries may have `"kind": "document"` and `"url": ""` for material that has no web link (the three research PDFs: `doc-airgap`, `doc-pk-bank`, `doc-pk-mfg`). The validator requires a url unless `kind` is `document`; `srcLinks`, the Sources table, the note editor and the PDF/PPTX report show such sources as plain text. The research notes cite only these documents; they are summaries of desk research, not facts re-verified in SecSim, so keep the "confirm before quoting" wording and never promote their claims into `catalog.json` as VERIFIED without a primary source.
  - **Icons:** each card has exactly one real `<svg class="card-icon">` (folder for projects, book for notes). There is no CSS `::before` icon any more; do not reintroduce one, because it drew a second icon behind the book.
  - `index.html` links carry `?v=YYYYMMDD`; bump it when you change CSS or JS so browsers do not keep serving stale files.
  - `window.SecSimNotesHost` (defined in `app.js`) is how `notes.js` gets project names, the user name, the byline helper and a re-render callback; `SecSimNotes.cards()` returns `[{t, html}]` for the page to merge and sort.
  - Tests assert the level rules: easy = 1 product and no open gaps; complex = 5+ products and 5+ channels; specific lessons for `medium-law`, `medium-remote`, `hard-logistics` and `hard-health`.
  - The AI assistant is on the separate `chatbot` branch. Merging it will touch `showProjects` (the `secsim:view` event) and `index.html` script tags; keep both features.
- **Project details:** Customer requirements stores `customer.projectName` and `customer.description` alongside the existing company field. Bundled projects start with their scenario title and requirements text. Older saves populate missing fields on open, preserving company names and existing architecture data.
- **Project deletion:** Each project card has a trash button. A themed modal names the project and requires confirmation. Cancel or Escape leaves it in place. Deleted examples are stored as null entries in `secsim_projects_v1` so the bundled data does not repopulate their cards. A failed storage write leaves the project in place and shows an error in the dialog.
- **Project navigation:** Login opens the project picker. The example cards and the dashed **New project** card open Customer requirements. **Projects** returns to the picker. The modelling notice closes the signed-in page.
- **Persistence:** Per-project state is stored in browser localStorage under `secsim_projects_v1`. If that key is absent, the picker loads the previous single workspace from `secsim_state_v1`. Edits autosave, and **Save project** writes the same state and reports success or failure.
- **Diagrams:** The default comparison is side by side. At viewport widths of 1100px or less the lanes stack. Each project can also select stacked layout explicitly.
- **Report and replay checks:** Open an example, play and reset a scenario, then open **7. Export project** and download both files. Check all four diagrams, both lanes for every scenario, traffic assumptions and the source directory. Repeat with a blank project. PDFs contain raster pages, while PowerPoint uses native text and embedded diagram images.
- **Complete:** Step 4 adds a slide-style block diagram (`renderLogical`), a cabled deployment topology (`renderGraph`), example 4 (`channels`, from the owner's slide) and Customer-tab editors for layout and cabling. Earlier: Phase 1 research, browser prototype, Step 2 appearance and deployment topology, and Step 3 traffic paths. Step 3 covers hairpins; hops, latency and TLS inspection points; the bypass matrix; certificate pinning; and path animation. Tests assert the hairpin outcomes for all three examples. The updated security-console theme defaults to dark and honors saved appearance preferences. The same deployment renderer serves Diagrams and Attack. A component's animation target resolves to the device it runs on.
- **Half-done:** none.
- **Very next step:** Wait for the owner's next specifications. If asked to continue without them, close the verification gaps listed in `PROJECT_STATUS.md` → Findings, starting with:
  1. the Panorama per-mode table;
  2. the Cortex XDR Analytics Alerts reference (lateral movement);
  3. the PAN-OS security-policy zone docs (segmentation);
  4. the Forcepoint DLP endpoint channels (web upload).

## Commands
```
node tools/build-data.mjs              # validate + regenerate data/bundle.js (run after any JSON edit)
node tools/test-model.mjs [--verbose]  # model tests with fairness assertions
node tools/smoke-browser.mjs <outdir> [--quick]  # headless browser run + screenshots; --quick plays one scenario per project
node tools/smoke-notes.mjs [shot.png]  # Projects page levels + notes (create, edit, cancel/confirm delete, persistence)
```
Open `index.html` directly to use the app (login `admin`/`admin`).

## Gotchas and dead ends
- Notes: never put a `data-note` attribute on anything except note cards. The document-level click handler opens the editor for the closest `[data-note]`; this bug happened once.
- Changing a learning project's products or catalog capabilities can break its lesson. Run `node tools/test-model.mjs`, which checks each level's promise.
- Step 4 honesty points:
  - Prisma AIRS is PARTIAL. Docs name prompt injection, data leakage and insecure output, and describe an instance "within your cloud environment"; reply inspection and on-prem coverage are not confirmed.
  - The BOLA gap (OWASP API1:2023) must stay open unless a product is verified to enforce object-level authorization; the fix is in code.
- `examples.json` is now pretty-printed (one value per line) because it was regenerated by script; keep that format.
- The old column block renderer still exists in `diagrams.js` as the fallback for projects without a channel layout.
- Deployment links represent logical zone flow. Tooltip details come from the deployment model. Generic current tools are grouped by zone when their host placement is unspecified.
- `fetch()` of `data/catalog.json` fails on `file://`, hence the generated `bundle.js`. Don't remove it.
- The Diagrams, Attack and Traffic paths tabs all render lanes with the same element IDs; `switchTab` clears the hidden ones. Keep that.
- Traffic paths, honesty points:
  - CrowdStrike publicly documents pinning only for **update delivery** to the sensor.
  - Palo Alto does **not** say the Cortex XDR agent pins; it only advises an SSL decryption exclusion if the agent can't connect.
  - Don't overstate either.
- In the hybrid example, the proposed lane still hairpins for remote → cloud app (via the service connection). That is intentional and correct for that design; the fix would be a ZTNA connector in AWS.
- Bash heredocs containing apostrophes broke once in this environment; for long Python edits, write a script file to the scratchpad and run it.
- Forcepoint's DLP protector hardware table is internally inconsistent (a "RAM 4/8" row and a "Memory 2 GB/4 GB" row). RAM is deliberately `null`.
- CrowdStrike's technical docs are behind a login. Public pages give no sensor sizing; the Dell KB 000177899 is used as a secondary source for OS support and hostnames.
- `help.forcepoint.com/dlp/10.4.0/` returned 403 to automated fetches late in the session. The Forcepoint SSE guide at `help.forcepoint.com/fpone/sse_admin/prod/` worked.
- `crowdstrike.com/.../falcon-xdr/` is a 404; the Insight XDR info is on `/platform/endpoint-security/`.
- Cortex docs: `cortex-xdr-agent-resource-requirements` does not exist. Use `.../cortex-xdr-agent-resource-usage.md`.
- **Fairness bugs already fixed; don't reintroduce them:**
  - a protector ICAP block without a proxy;
  - credit for WildFire EML analysis without a mail integration;
  - ZTNA "blocking" while the VPN is still active;
  - exfiltration stopping at the first blocked channel.

## Rules the next model must keep (from the owner's brief, Section 2)
- **Zero tolerance for fiction.** Every product fact (components, deployment options, ports, prerequisites, data flows, detection capabilities) must come from vendor documentation or another primary source found via web search or fetch.
- Every fact in the catalog carries a status: `VERIFIED` (source URL and access date), `PARTIAL` (say which part), or `UNVERIFIED` (never present as fact; the UI shows a visible "Unverified" badge).
- Do not guess hardware numbers. If a prerequisite is not published, store `null`, mark it unverified, and tell the owner.
- If something the owner said is wrong or outdated (product names change, such as Forcepoint ONE modules), tell them instead of going along with it.
- Simulated attack outcomes are **models**, not measurements. Label them as such, and base each step on documented product behaviour with a source. Be fair: if the **current** architecture would already catch an attack, show that honestly. Do not rig results toward the proposed solution.
- Vendor names and logos are trademarks. Use text labels, keep the "not affiliated with any vendor" disclaimer, and do not copy vendor artwork.
- Keep `PROJECT_STATUS.md`, `HANDOVER.md` and `README.md` updated after every milestone and before ending a session. The README describes only what works now; planned items go under Roadmap.
- Login is a client-side demo gate; never describe it as secure.

## Start-here checklist
1. Read `PROJECT_STATUS.md` (open questions, findings).
2. Run `node tools/build-data.mjs && node tools/test-model.mjs`; both must pass.
3. Open `index.html` and log in; click through the three examples.
4. Check whether the owner has answered the open questions or given new specifications.
5. Make small edits, rerun the tools, and update the three docs before you stop.
