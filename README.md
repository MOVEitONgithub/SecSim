# SecSim: Security Architecture Simulator

An open-source teaching and client-presentation tool. You describe a customer's current infrastructure, pick products from **Forcepoint**, **Palo Alto Networks** and **CrowdStrike**, and SecSim shows you:

- the **current** and **proposed** architecture as block diagrams (logical flow) and deployment diagrams (which host runs what);
- whether each product's **documented hardware prerequisites** fit the customer's servers;
- an **animated attack walk-through** (phishing, ransomware, data exfiltration, shadow SaaS, lateral movement) in two lanes, current vs proposed, showing where each attack is blocked, detected or missed.

> **Not affiliated with, endorsed or sponsored by Forcepoint, Palo Alto Networks or CrowdStrike.** Product names are trademarks of their respective owners. SecSim uses text labels and generic device icons.

## Accuracy and verification policy

Accuracy comes first. Every product fact in [`data/catalog.json`](data/catalog.json) carries a status:

| Status | Meaning |
|---|---|
| `VERIFIED` | Confirmed on the cited primary source (vendor documentation) on the access date shown. |
| `PARTIAL` | Partly confirmed; a note says exactly which part is not. |
| `UNVERIFIED` | Could not be confirmed. Never presented as fact. The UI shows a red badge. |
| `MODEL` | Used only in the Traffic paths tab, for statements SecSim derives from your inputs (for example "remote users bypass all network controls"). Not a vendor claim. |

Further rules:

- Hardware numbers are never guessed. If a vendor does not publish one, it is stored as `null` and shown as "Unverified".
- **Attack outcomes are models, not measurements.** Each step names the control that acted and links to its source. Real results depend on licences, configuration and tuning.
- **Fairness:** the proposed lane keeps all of the customer's current tools (unless you tick "Retired"), so the simulator never hides that the current architecture already catches an attack. The verdict says so explicitly ("Already caught by the current architecture").
- Capabilities marked `UNVERIFIED` are **excluded** from attack results by default (the conservative choice). A checkbox lets you include them.
- The customer's **current tools** are generic categories (for example "EDR (other vendor)") with **ASSUMED** typical capabilities. These are a teaching model, not facts about any real product.
- The three example companies are **fictional**.

## How to run

No build step, no backend, no install.

1. Download or clone the repository.
2. Open `index.html` in a modern browser (Chrome, Edge, Firefox). Double-clicking the file works.
3. Log in with `admin` / `admin`, then select a project card or create a blank project.

You can also host it on GitHub Pages: enable Pages for the repository root.

### About the login

The login is a **client-side demo gate only. It is not security.** The credentials are visible in `config.js` to anyone who opens the page source. Never use SecSim to protect real customer data, and do not enter confidential customer details on a shared or public deployment. Your entries are stored only in your own browser (`localStorage`).

### `config.js`  HI

A browser cannot read a real `.env` file, so `config.js` plays that role:

| Setting | Purpose |
|---|---|
| `APP_NAME` | Tool name shown on the login page, header and browser tab. Renaming the project is a one-line change here. |
| `USER_NAME` | Shown as "Welcome, &lt;USER_NAME&gt;". Ships as a placeholder; replace it with your name. |
| `LOGIN_USER`, `LOGIN_PASSWORD` | The single demo login (default `admin` / `admin`). |

## Current features (what works today)

- **Projects:** The welcome page opens after sign-in. Open an example or choose **New project** to start blank. Use **Projects** in the header to switch. Each project autosaves in the browser, and **Save project** shows whether the save succeeded. Use the trash button on a card to delete it after confirming in the themed dialog.
- **Appearance:** The security-console theme opens in dark mode with mint accents, a grid backdrop and a radar-inspired sign-in screen. Switch to Light from the login page or app header. Your browser remembers the choice.
- **Projects page**: a centred **New project** and **New note** pair, then one grid of simple cards (no headings, groups or level tags). Projects show a folder icon and notes a book icon. Every card shows its title, company (or linked project) and **By <creator> · date**. Cards are ordered purely by creation time, oldest first, with projects and notes mixed, so anything you create appears after what already exists. Hover a learning project to see its learning goal.
- **Search and filter**: a search bar and an **All items / Projects only / Notes only** drop-down sit between the create buttons and the cards. Search matches title, company, owner and written requirements for projects, and title, note text, tags, linked project and owner for notes. Several words must all match, case does not matter, and a count shows "Showing X of Y". Creating a new note or project clears the search so it is never hidden.
- **Owner and created-on date**: in a project's **Customer requirements → Project details** you can type the owner and pick the creation date by hand. The card and the ordering follow immediately. Changing the date keeps the time of day, so projects made on the same day keep their order. Clearing the owner falls back to your name. **Clear date** (next to the date) asks for confirmation, then hides the date: the card shows just "By <owner>". The card keeps its place in the order, and picking a date again brings the date back.
- **Learning path**: 9 graded practice projects, all fictional. Their levels (Easy, Medium, Hard, Complex) are in the titles.
  - **Easy 1 Corner Dental Clinic:** EDR over antivirus, and USB control.
  - **Easy 2 Blue Fern Cafés:** cloud web gateway and CASB with no servers.
  - **Easy 3 Hilltop Primary School:** NGFW URL filtering and file analysis.
  - **Medium 1 Riverside Law Partners:** email and USB DLP, with an amber hardware result.
  - **Medium 2 Northstar Remote Accounting:** a VPN hairpin removed by Prisma Access and ZTNA.
  - **Hard 1 Granite Logistics Group:** a failing hardware plan to fix, and the UNVERIFIED toggle.
  - **Hard 2 Medisphere Clinics Network:** certificate pinning, the SmartEdge private-network hairpin, and a connector on an undocumented hypervisor.
  - **Complex 1 Atlas Digital Bank:** five channels, an AI assistant and an API, keeping the EDR that works, and gaps no product closes.
  - **Complex 2 Orbital Manufacturing Group:** multi-site and multi-cloud, five DLP components, and gaps left open by UNVERIFIED evidence.
- **Notes**:
  - Notes have a title, a linked project (the editor has an **Open project** button), tags and free text, and are saved in your browser. The note editor has the same **Owner (created by)**, **Created on** and **Clear date** controls as projects. A new note starts as you (`USER_NAME` from `config.js`) with today's date, and both can be changed before saving. Clearing asks for confirmation, and after saving the card shows just "By <owner>" while keeping its place in the order.
  - Click a note to edit it. Deleting always asks for confirmation.
  - 19 sample notes ship with the app: 8 learning notes (start here, badges, hairpins, certificate pinning, open gaps, product renames, a hardware study note, a meeting checklist). Factual notes link to their sources.
  - **11 research notes** summarise three research documents (air-gapped and hybrid architectures, a Pakistani bank use case, and a Pakistani manufacturing use case): air-gapped zones, the hybrid segmented link, SBP rules, NADRA as a fourth data channel, ASM vs XDR, a licensing snapshot, Falcon vs Cortex XDR and the DLP field, manufacturing regulation, incidents and OT/IT fit, plus a **"Confirm before you quote"** note listing everything the research itself flags as unconfirmed. Each cites its source document, and each says what is verified and what is not.
  - Bundled projects and notes show "By SecSim (sample)"; yours show your name.
- **Case studies** (also fictional):
  1. *Fully on-premises* manufacturer: Palo Alto NGFW + Panorama, Forcepoint DLP, Cortex XDR. One host is deliberately undersized, so the hardware check shows a warning.
  2. *Hybrid* logistics firm: Prisma Access (with ZTNA, the VPN is retired), Palo Alto SaaS Security, Forcepoint DLP, CrowdStrike Falcon and Identity Protection. Its existing EDR already stops ransomware, and the tool says so.
  3. *Fully cloud* startup: Forcepoint Data Security Cloud (SWG, CASB, ZTNA), CrowdStrike Falcon and Identity Protection.
  4. *Three channels (slide)*: an AI chatbot, a partner API and email, laid out exactly like the owner's slide. Proposal: Prisma AIRS, Forcepoint DLP, CrowdStrike Falcon and Identity Protection. The API gateway's "checks identity, not ownership" gap (OWASP API1 BOLA) stays open, because it is fixed in code, not with a product.
- **1. Customer requirements:** enter a project name, company name and written requirements. Both names appear on the Projects page. Edit servers (CPU, RAM, disk, OS/hypervisor, zone), network devices and current security tools; switch the DMZ, Internal and Cloud zones on or off. Mark current tools as retired in the proposal.
- **2. Products:** 12 products from 3 vendors. The in-depth products (Forcepoint DLP, Forcepoint Data Security Cloud, Palo Alto NGFW/Panorama, Cortex XDR, Prisma Access, CrowdStrike Falcon) have expandable, selectable components, ports and capabilities, each with sources and badges.
- **3. Diagrams:** compare current and proposed architecture side by side on wide screens. Lanes stack automatically in narrow windows, and you can also choose the stacked layout.
  - **Block diagram:** drawn like a slide, with zone columns, one row per channel, arrows between the actually connected blocks, and assumed gaps in red. The proposed lane marks each gap "✓ Closed" (with the product and its verification status) or "✗ Still open". Edit the layout in the Customer tab.
  - **Deployment diagram:** the physical topology with real cabling (Internet → router → firewall → switches → servers and endpoints), and what runs on each host. Recorded links are solid, inferred defaults are dotted, and Internet, logical or planned links are dashed. Set *Uplink*, *Plugs into* and *Runs on* in the Customer tab. Hover, focus or tap a device for details.
- **4. Hardware check:** assign each customer-hosted component to a host or to "new host". Requirements on one host are summed and compared to the documented minimum and recommended sizes. OS/hypervisor support and documented co-location rules are checked too. You get "All documented prerequisites fit" when they do, and "Unverified" where vendors publish no figure. Endpoint-agent prerequisites are listed separately.
- **5. Attack simulation:** five scenarios animated on all four diagrams, with a pulsing signal, segmented progress indicator, live lane outcomes, reduced-motion support, per-step outcome, acting control, verification badge and a plain-language verdict for each lane.
- **6. Traffic paths:** for typical flows (office or remote user → SaaS, datacentre app, cloud app), SecSim builds the path in both lanes and shows:
  - **Hairpins:** where traffic goes to an intermediate site (usually HQ) and back out. Full-tunnel VPN, service-connection backhaul and SmartEdge proxying of private networks are all detected.
  - **Three measures per flow:** **hops**, **latency** (≈ ms, from editable assumptions) and **TLS inspection points** (how many devices decrypt the traffic).
  - **What bypasses what:** for example split tunnels, decryption exclusions, Microsoft 365 bypass, GlobalProtect internal host detection, ZTNA connectors, SmartEdge bypass lists and unmanaged devices.
  - **Certificate pinning:** which client enforces pinning, and at which inspection point on its path a decryption exclusion is needed.
  - A ▶ button animates any flow on the block and deployment diagrams. Paths and latency are a **MODEL**: latency inputs are illustrative defaults, so replace them with measured RTTs.
- **7. Export project:** download a PDF or PowerPoint (`.pptx`) for the open project. Both include requirements, inventory, selected products, current and proposed diagrams, sizing, all five scenario comparisons, traffic analysis and sources. PowerPoint text is editable. The diagrams and replay outcomes are static in both formats. Downloads work offline when opening `index.html` directly.
- **Sources & catalog:** verification counts, every non-verified fact with what is missing, the assumed generic categories, and all sources with access dates.

## Roadmap (planned, not built)

- Close the open verification gaps (see `project-docs/PROJECT_STATUS.md`).
- Drag-and-drop diagram editing and standalone PNG diagram downloads.
- More scenarios and more products modelled in depth.
- Saving and loading customer files (JSON import/export).
- Further specifications from the project owner before the full simulation is built.

## Contributing to the catalog

1. Edit [`data/catalog.json`](data/catalog.json) (product facts) or [`data/examples.json`](data/examples.json) (example companies).
2. Every fact needs a `status`, and `VERIFIED` needs at least one entry in `sources`, which points to `catalog.sources` with a URL and an access date. `PARTIAL` and `UNVERIFIED` facts need a `note` explaining what is missing.
3. Run `node tools/build-data.mjs`. It validates the files and regenerates `data/bundle.js`, which the page loads. Browsers block reading local JSON over `file://`, which is why the bundle exists.
4. Run `node tools/test-model.mjs`. It runs every example through every scenario and checks the fairness rules.
5. Optional: `node tools/smoke-browser.mjs <folder>` drives headless Chrome or Edge through every tab and scenario, and saves screenshots.
6. In the pull request, cite primary sources (vendor documentation), not blogs.

Requires Node.js 18+ for the tools only; the app itself needs nothing but a browser.

## Project files

- `index.html`, `css/styles.css`, `js/app.js`: UI
- `js/report.js`, `js/vendor/`: project report layout and locally bundled PDF and PowerPoint writers with licenses
- `js/model.js`: pure logic (attack evaluation, hardware check, diagram models)
- `js/diagrams.js`: SVG renderer and animation
- `data/`: catalog, examples, generated bundle
- `tools/`: validator, tests and browser smoke test
- `project-docs/`: project status and handover notes

## License

MIT. See [LICENSE](LICENSE).
