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

### Optional: AI project assistant (needs the local server)

A chat icon on the **Projects** page lets you describe a project in plain language and have it created, changed or deleted. **Every create, modify or delete opens a confirmation pop-up first; nothing changes until you click Confirm.**

1. Copy `.env_example` to `.env` and set `OPENAI_API_KEY=...`. `.env` is git-ignored; never commit it.
2. Run `node tools/serve.mjs` in the project folder (Node.js 18+, no installs).
3. Open http://localhost:8787 (not the file directly), log in, and click the chat icon at the bottom right.

Why a local server: a browser cannot read `.env`, and a key placed in page JavaScript would be visible to anyone. The server keeps the key on your machine and forwards only the assistant's requests to OpenAI. It listens on 127.0.0.1 only, refuses other websites' requests, and never serves dot-files such as `.env` or `.git`. On GitHub Pages or `file://`, the assistant shows how to start it, and everything else works as before.

Cost and tokens:
- The default model is `gpt-4o-mini`; change it with `OPENAI_MODEL` in `.env`.
- Each request sends a short fixed instruction, a one-line index of your projects, full details only of the projects your message names, and the last few messages. Answers come back as strict JSON with a length cap.
- A typical "create a project" request used about 1,200 input and 180 output tokens in testing. Each reply shows its token count.
- The assistant may only use catalog product IDs and tool categories, and it never invents vendor facts. Unknown server sizes are left empty and flagged in the pop-up.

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
- **Example project cards**, all fictional:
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
