# SecSim: Project Status

_Last updated: 2026-11-27 (project reports and attack replay)_

## Goal and scope
A free, open-source tool for teaching and client presentations. You enter a customer's infrastructure, compare current vs proposed security architectures (Forcepoint, Palo Alto Networks, CrowdStrike) as diagrams, check the documented hardware prerequisites, and replay attack scenarios. Accuracy first: every product fact is sourced and labelled VERIFIED, PARTIAL or UNVERIFIED.

## Current phase and progress
- Phase 1 (Research): **done for this round.** Findings are in `data/catalog.json`.
- Phase 2 (Prototype): **done.** It works in the browser, the model tests pass, and the browser smoke test reports no JS errors.
- Step 2 (Appearance and deployment topology): **done.**
- Step 3 (Traffic paths: hairpins, hops/latency/TLS-inspection measures, bypass matrix, certificate pinning): **done.**
- Step 4 (Block diagram laid out like the owner's three-channel slide, deployment diagram showing real cabling, slide added as example 4): **done.**
- Tab 7 downloads the active project as a PDF or PowerPoint presentation. The attack replay includes a live two-lane readout and honours reduced-motion preferences.
- AI project assistant (chat icon on the Projects page; OpenAI via a local proxy; confirmation pop-up before every create, modify or delete): **done.**
- Further simulator specifications are pending.

## Done
- A signed-in project picker with example cards and a dashed **New project** card. Projects open on **Customer requirements**. The header includes **Projects**, **Appearance** and an arrow-labelled logout control.
- Browser autosave stores each project separately. **Save project** reports persistence status and the previous workspace is migrated when available.
- Current and proposed diagrams start side by side and stack at narrow widths. The modelling notice appears at the bottom of the signed-in page.
- Project docs, README, LICENSE (MIT, your name is a placeholder).
- Catalog: 13 products, 31 components, 46 sources. Product facts: 72 VERIFIED, 27 PARTIAL, 8 UNVERIFIED. Step 4 added Palo Alto Prisma AIRS (AI Runtime Security) and the OWASP API1 BOLA source. The new `network` section adds sourced facts on hairpins, decryption, pinning and bypasses (see Findings).
- Prototype: login, welcome screen, 3 fictional example companies (on-prem, hybrid, cloud), customer form, product picker, block and deployment diagrams, hardware check, 5 animated attack scenarios, sources page.
- Tooling: data validator/bundler, model tests (fairness assertions), headless-browser smoke test.
- Light and dark palettes across the login page and all tabs. The security-console theme defaults to dark and remembers the selected appearance in the browser.
- **Block diagram, channel layout (Step 4):**
  - Drawn like the owner's slide: zone columns (for example External, DMZ, Internal network, Data and identity) and one row per channel (chatbot, API, email).
  - Arrows run between the actually connected blocks, including cross-row flows such as "API services → Customer data". Assumed gaps appear in red under the block, and a caption sits underneath.
  - In the proposed lane, each gap shows "✓ Closed" with the product chip and its status, or "✗ Still open". A gap counts as closed only if a selected product provides one of its listed capabilities, following the same rules as the attack model.
  - Fully editable in the Customer tab (columns, rows, blocks, gaps, flows, caption). All four examples have a layout. Blank projects can create one, or keep the automatic zone view.
- **Deployment diagram, cabled topology (Step 4):**
  - Real device-to-device links, from the Internet to the router, firewall, DMZ, core, data and access switches, then to servers and endpoints.
  - New customer fields: `network[].uplink`, `servers[].switch` and `tools[].host`. A link left unrecorded is inferred and drawn dotted. Internet, logical and planned links are dashed.
  - What runs on each host is listed under it (current tools and proposed components). A proposed NGFW appliance is drawn in place of the firewall it replaces.
- **Example 4, "Three channels (slide)", Meridian Digital Services (fictional):** the slide reproduced block for block, with explicit cabling. Proposal: Prisma AIRS, Forcepoint DLP, CrowdStrike Falcon and Identity Protection.
  - 5 of 6 gaps close; the chatbot closes only as PARTIAL.
  - The API gateway "checks identity, not ownership" gap honestly stays open: it is OWASP API1:2023 BOLA, fixed in the API code.
- **Traffic paths tab (Step 3):**
  - Six typical flows per lane: office or remote user → SaaS, datacentre app, cloud app.
  - Per flow: hairpin detection, hops, ≈ latency and TLS inspection points, with a change summary (current vs proposed).
  - Editable network assumptions, a "what bypasses what" table, a certificate-pinning table, and animation on the diagrams.
- Deployment topology displayed in both comparison lanes and the attack view. Colored zones, generic device icons, and solid or dashed logical links follow the visual reference. Device details show roles, assigned software, and verification status on hover, keyboard focus, or tap.

## In progress
- Nothing currently in progress.

## Next (recommended)
1. Close the highest-value verification gaps (listed under Findings).
2. Your review of the four example companies (especially example 4 against your slide) and the five scenarios' step definitions.
3. Then your further specifications for the full simulation.

## Decisions (dated)
- **2026-12-02:** The AI assistant runs through a local proxy, `tools/serve.mjs`, not in the browser.
  - A browser cannot read `.env`, and a key in page JavaScript would be public on GitHub Pages.
  - The proxy binds to 127.0.0.1, rejects other origins and never serves dot-files.
  - The static app still needs no backend; the assistant is optional.
- **2026-12-02:** The assistant only *proposes* actions as strict JSON (Structured Outputs). `js/chat.js` validates them against the catalog and shows a confirmation pop-up; only Confirm calls the project API.
- **2026-12-02:** Default model is `gpt-4o-mini`, configurable with `OPENAI_MODEL`.
  - OpenAI's pricing page lists it at $0.15 / $0.60 per 1M input/output tokens; it is in the Chat Completions model list, supports strict `json_schema`, and has no reasoning-token overhead.
  - Cheaper per-token models listed there (`gpt-5-nano`, `gpt-6-luna`) are untested with this schema.
- **2026-12-02:** Token budget:
  - The static prefix (fixed instructions plus schema) comes first, so OpenAI's automatic prompt caching can apply.
  - Context is a one-line-per-project index, plus full details only for projects named in the message (at most 2).
  - The last 6 messages are sent, with assistant turns stored as their short reply only.
  - Output is capped by `max_completion_tokens` (1,200 by default) at temperature 0.2.
  - Measured: about 1,183 in / 183 out tokens for a create request, roughly $0.0003.
- **2026-11-27:** Plain HTML/CSS/JS with no build step (as you specified). Streamlit was not considered necessary.
- **2026-11-27:** The catalog stays in `data/catalog.json`. Browsers block `fetch()` of local files over `file://`, so `tools/build-data.mjs` validates the JSON and generates `data/bundle.js`, which the page loads. JSON remains the source of truth.
- **2026-11-27:** The proposed lane **keeps all current tools** unless marked "Retired". This keeps comparisons fair: the proposal can never look better simply because existing controls were dropped.
- **2026-11-27:** UNVERIFIED product capabilities are **excluded** from attack results by default (conservative); there is a toggle to include them.
- **2026-11-27:** Current tools are generic **categories** with ASSUMED typical capabilities, not real products.
- **2026-11-27:** The hardware check sums the **minimum** and the **recommended** requirements per host. On a hypervisor host, components count as separate VMs (co-location rules do not apply). On a bare OS, the documented co-location rules apply.
- **2026-11-27:** The exfiltration scenario uses "channels" mode: USB, web and email are independent attempts, because one blocked channel does not stop an insider trying another.
- **2026-11-27:** In the hybrid example, Forcepoint SSE was swapped for Palo Alto SaaS Security, to avoid an unrealistic double cloud proxy alongside Prisma Access.
- **2026-11-27:** Third traffic measure = **TLS inspection points**. It drives latency, it is where certificate-pinned apps break, and it is where decryption exclusions (bypasses) must be configured, so it ties the other two requests together.
- **2026-11-27:** Latency is computed from **ASSUMED, editable** segment RTTs plus per-device and per-inspection costs. No vendor publishes per-device latency figures, so none are claimed.
- **2026-11-27:** Routing assumptions are explicit switches in the Traffic paths tab:
  - a proposed NGFW replaces the current perimeter firewall;
  - with GlobalProtect internal host detection and no internal gateway, office users go via the HQ edge;
  - SmartEdge proxies "all HTTP" and private networks unless excluded (the vendor default);
  - a ZTNA connector serves apps in the zone where it is placed.
- **2026-11-27:** New status `MODEL` for statements SecSim derives itself (only in the traffic-paths bypass list). The validator forbids MODEL elsewhere and forbids MODEL entries citing sources.
- **2026-11-27:** Example companies are fictional (Northwind Precision Manufacturing, Bluepeak Logistics, Skyline Health Analytics).

## Corrections to the original brief
- **Forcepoint ONE is now "Forcepoint Data Security Cloud"** (Forcepoint's own page says so). Its SSE admin guide covers SWG, CASB and ZTNA. The endpoint agent is called the **SmartEdge Agent**. The public product page does not mention ZTNA; the admin guide does.
- **"Falcon XDR"** is marketed as **Falcon Insight XDR**. Falcon Identity Protection now sits under **"Next-Gen Identity Security"**, and Falcon Data Protection under **"Data Security"**.
- **Cortex XDR is cloud-delivered.** Even an "on-prem" design has a cloud tenant; only the Broker VM is on-prem.
- Forcepoint DLP docs are at **10.4**. The management server is Windows Server 2016/2019/2022. SQL Server Standard/Enterprise **cannot** reside on the management server; SQL Express can.

## Open questions for you
- AI assistant: should it also be able to edit the channel layout, cabling or hardware placement? It currently edits project details, zones, servers, devices, current tools and proposed products.
1. Should the hardware check use the **minimum** or the **recommended** size as the pass/fail line? (Currently: minimum = red if exceeded, recommended = amber.)
2. Do you want named vendor products as "current tools" (for example "Customer already has Palo Alto NGFW"), or keep generic categories?
3. Do you have a Forcepoint, Palo Alto or CrowdStrike support login? Several gaps (Falcon sensor sizing, the DLP Certified Product Matrix) are behind vendor logins.
4. For traffic paths: do you want **branch offices** modelled (Prisma Remote Networks, SD-WAN)? Currently there is one HQ site plus remote users.
5. Should latency defaults be set per region (for example, Pakistan/Gulf to the nearest PoP) instead of generic values? Real PoP locations would need per-vendor research.
6. Example 4: should the chatbot and API channels get their own attack scenarios (prompt injection, BOLA object-ID tampering)? They are not in the five current scenarios.
7. Should the deployment diagram also show interface names or VLANs on links (for example outside, DMZ, inside)? The customer form does not capture them yet.
8. Should an inbound email-security product be added? None of the catalog products is modelled as an inbound mail gateway, so phishing step 1 has no proposed control.

## Findings
**Verified (highlights):** Forcepoint DLP 10.4 management, supplemental, protector-disk/CPU and analytics sizing, OS support and ports; Cortex XDR Broker VM sizing, hypervisors and ports; Cortex XDR agent prerequisites; VM-Series sizing; Prisma Access components and ZTNA Connector sizing; Forcepoint SSE ZTNA connector sizing; Falcon Prevent, Insight XDR and Device Control descriptions.

**Partial:**
- Panorama sizing: figures read, but which mode they apply to did not render.
- Forcepoint DLP protector RAM: the vendor table is internally inconsistent, so RAM is stored as unknown.
- Supplemental-server component list and primary fingerprint repository: read from search excerpts only.
- Falcon OS support and cloud hostnames: from a Dell KB, a secondary source.
- Prisma Access phishing URL blocking: depends on licence.
- SaaS Security blocking: policy pages not read.

**Traffic paths (Step 3):**
- Verified:
  - Microsoft's hairpin definition and its bypass and split-tunnel guidance.
  - The PAN-OS predefined decryption exclusions: pinned-cert sites are not decrypted, and excluded traffic cannot be inspected.
  - Forcepoint's SSL decryption bypass and SmartEdge bypass/exclusion controls, including that private networks are proxied by default.
  - Forcepoint's list of pinned apps ("inspection cannot be performed").
  - CrowdStrike pins certificates for **update delivery** to the sensor.
  - Cortex XDR's advice to add its FQDNs to the SSL Decryption Exclusion list if the agent can't connect.
  - GlobalProtect internal host detection.
- Partial:
  - Prisma Access decryption (search excerpt only).
  - That a pinned Falcon sensor needs an exclusion: the general pinning behaviour is verified, but CrowdStrike's own instructions are behind a login.
  - ZTNA bypassing the HQ perimeter (SecSim's inference).
- Unverified: whether the Cortex XDR agent pins certificates; whether *all* Falcon sensor traffic (not just updates) is pinned.

**Unverified:**
- CrowdStrike Falcon sensor CPU/RAM/disk (not public).
- Forcepoint DLP endpoint agent sizing.
- SQL Server sizing for DLP.
- Whether Falcon Identity needs a sensor on domain controllers.
- Cortex XDR lateral-movement detection.
- NGFW zone segmentation (PAN and Forcepoint) as a sourced capability.
- Forcepoint DLP endpoint blocking of browser uploads.
- GlobalProtect app requirements.

The full live list is on the app's **Sources & catalog** tab.

## Known issues, risks, limitations
- Attack results are a capability-matching model, not a traffic simulation. They ignore placement subtleties (for example, Prisma Access protects mobile users but not HQ users, unless traffic is steered there).
- Diagrams are auto-laid out. Long device names are shortened on the canvas and available in device details. Deployment links represent logical zone flow. The customer form does not capture port-level cabling or per-device placement for generic current tools.
- Vendor docs change; facts carry access dates and need periodic re-checks.
- `help.forcepoint.com/dlp/10.4.0/` returned 403 to automated fetches part-way through; some pages were read earlier in the session.
- Editable projects are stored in localStorage. The PDF and PowerPoint downloads are presentation snapshots. JSON project backup and restore remain on the roadmap.
- The traffic-path model is simplified:
  - one HQ site, no branches;
  - the Internet counts as one hop;
  - the first application server in a zone stands in for "the app";
  - latency is additive from assumed RTTs (no queuing or bandwidth effects).
  - In the current lane, the "SaaS" flows also carry agent and pinned-app traffic for the pinning analysis.

## How to run
Open `index.html` in a browser and log in with `admin` / `admin`. After editing `data/*.json`, run `node tools/build-data.mjs`. For the AI assistant, put `OPENAI_API_KEY` in `.env`, run `node tools/serve.mjs` and open http://localhost:8787.

## Changelog
- **2026-12-02:** AI project assistant:
  - A chat icon on the Projects page only, opening a chat panel.
  - The assistant proposes create, modify or delete actions, and a confirmation pop-up lists each change, with warnings for anything invalid.
  - New `tools/serve.mjs` (local server and OpenAI proxy) and `js/chat.js`, plus `window.SecSimProjects` (project API in `app.js`) and `secsim:view` events.
  - New `tools/smoke-chat.mjs`, a 15-check browser test with mocked AI replies (zero API cost).
  - `.env_example` now documents `OPENAI_MODEL` and `OPENAI_MAX_OUTPUT_TOKENS`.
- **2026-11-27:** Added offline project reports in tab 7 and an outcome-coloured attack replay with per-step progress.
- **2026-11-27:** Step 4:
  - New slide-style block-diagram renderer (`renderLogical`) and channel-layout model (`logicalModel`) with gap resolution.
  - The deployment diagram was rewritten as a cabled topology (`renderGraph`), with uplink, switch and host fields.
  - Example 4 added from the owner's slide.
  - Prisma AIRS added (PARTIAL), with the OWASP BOLA source; generic tool categories "WAF" and "API gateway" added.
  - Customer-tab editors added for the layout and the cabling.
  - Validator checks for layout and cabling references; tests for gap closure and cabling.
  - Saved example projects adopt their layout once.
- **2026-11-27:** Replaced the read-only project introduction with editable project name, company name and written requirements. Both names appear on the project cards.
- **2026-11-27:** Added trash buttons to project cards and a light/dark confirmation dialog. Confirmed deletions persist for both custom and example projects.
- **2026-11-27:** Added the project landing page, per-project saving, responsive diagram comparison, and footer placement for the modelling notice.
- **2026-11-27:** Step 3 added the Traffic paths tab:
  - hairpin detection;
  - hops, latency and TLS inspection points per flow;
  - the bypass matrix and the certificate-pinning table;
  - the `network` catalog section with 9 new sources;
  - a "Remote users" node on the diagrams;
  - validator checks for the network facts;
  - traffic assertions in the tests and a Traffic-paths step in the smoke test.
- **2026-11-27:** Step 2 added the persisted Appearance selector, redesigned the palettes and deployment topology, and included configured network devices across all enabled zones in deployment views.
- **2026-11-27:** Session 1. Research (Phase 1) plus a working prototype (Phase 2). Three fictional example companies. Fairness fixes after the first test run: protector web-DLP now needs an ICAP proxy; WildFire email analysis removed from phishing step 1; VPN-bypass rule for ZTNA; exfiltration evaluated per channel. Panorama hypervisor list removed (not sourced). Layout toggle added.
- **2026-11-27:** Project docs created.
