// Validates data/catalog.json + data/examples.json and regenerates data/bundle.js.
// Usage (from the project root):  node tools/build-data.mjs
// Why a bundle? Browsers block fetch() of local files opened via file://, so the
// app loads data/bundle.js as a plain <script>. The JSON files stay the source of truth.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const catalog = read("data/catalog.json");
const examples = read("data/examples.json");
const notes = read("data/notes.json");

const errors = [];
const STATUSES = new Set(["VERIFIED", "PARTIAL", "UNVERIFIED"]);
const srcIds = new Set(Object.keys(catalog.sources));
for (const [id, s] of Object.entries(catalog.sources)) if (!s.url && s.kind !== "document") errors.push(`source ${id}: needs a url, or kind "document"`);

function checkFact(where, f) {
  if (!f) return;
  if (!STATUSES.has(f.status)) errors.push(`${where}: bad status "${f.status}"`);
  for (const s of f.sources || []) if (!srcIds.has(s)) errors.push(`${where}: unknown source "${s}"`);
  if (f.status === "VERIFIED" && !(f.sources || []).length) errors.push(`${where}: VERIFIED without a source`);
  if (f.status !== "VERIFIED" && f.status && !f.note && where.endsWith(".hw")) errors.push(`${where}: ${f.status} hardware needs a note`);
}

const compIndex = new Map();
for (const p of catalog.products) {
  checkFact(`${p.id}.description`, p.description);
  checkFact(`${p.id}.deploymentModes`, p.deploymentModes);
  for (const c of p.components) {
    if (compIndex.has(c.id)) errors.push(`duplicate component id ${c.id}`);
    compIndex.set(c.id, p.id);
    checkFact(`${c.id}.role`, c.role);
    checkFact(`${c.id}.hw`, c.hw);
    checkFact(`${c.id}.colocate`, c.colocate);
    if (!["onprem", "cloud", "endpoint", "appliance"].includes(c.placement)) errors.push(`${c.id}: bad placement`);
  }
  for (const port of p.ports || []) checkFact(`${p.id}.port ${port.port}`, port);
  for (const cap of p.capabilities || []) {
    checkFact(`${p.id}.cap ${cap.cap}`, cap);
    for (const cid of [].concat(cap.component)) {
      if (!p.components.some((c) => c.id === cid)) errors.push(`${p.id}.cap ${cap.cap}: unknown component ${cid}`);
    }
  }
}
// Network section (traffic paths). MODEL is allowed only for bypass statements, which are
// SecSim's own reasoning and are labelled as such in the UI.
const N = catalog.network;
if (N) {
  for (const [k, f] of Object.entries(N.concepts || {})) checkFact(`network.concepts.${k}`, f);
  for (const [k, f] of Object.entries(N.inspection || {})) { checkFact(`network.inspection.${k}`, f); if (!compIndex.has(k)) errors.push(`network.inspection: unknown component ${k}`); }
  for (const e of N.tlsSensitive || []) {
    checkFact(`network.tlsSensitive.${e.id}.pins`, e.pins); checkFact(`network.tlsSensitive.${e.id}.action`, e.action);
    if (!e.generic && !compIndex.has(e.component)) errors.push(`network.tlsSensitive.${e.id}: unknown component ${e.component}`);
  }
  for (const [k, f] of Object.entries(N.bypass || {})) {
    if (f.status === "MODEL") { if ((f.sources || []).length) errors.push(`network.bypass.${k}: MODEL must not cite sources`); }
    else checkFact(`network.bypass.${k}`, f);
  }
  for (const p of N.params || []) if (p.default === undefined) errors.push(`network.params.${p.id}: missing default`);
}

const productIds = new Set(catalog.products.map((p) => p.id));
for (const ex of examples.examples) {
  for (const pid of ex.proposed.products) if (!productIds.has(pid)) errors.push(`example ${ex.id}: unknown product ${pid}`);
  for (const [pid, comps] of Object.entries(ex.proposed.components)) {
    for (const cid of comps) if (compIndex.get(cid) !== pid) errors.push(`example ${ex.id}: ${cid} is not in ${pid}`);
  }
  const names = new Set(ex.servers.map((s) => s.name));
  for (const [cid, host] of Object.entries(ex.proposed.placement)) {
    if (!compIndex.has(cid)) errors.push(`example ${ex.id}: placement of unknown ${cid}`);
    if (host !== "__new__" && !names.has(host)) errors.push(`example ${ex.id}: unknown host ${host}`);
  }
  for (const t of ex.tools) if (!catalog.genericControls[t.category]) errors.push(`example ${ex.id}: unknown tool category ${t.category}`);
  // Physical cabling references.
  const devs = new Set(ex.network.map((n) => n.name));
  for (const n of ex.network) if (n.uplink && n.uplink !== "Internet" && !devs.has(n.uplink)) errors.push(`example ${ex.id}: ${n.name} uplink "${n.uplink}" is not a device`);
  for (const s of ex.servers) if (s.switch && !devs.has(s.switch)) errors.push(`example ${ex.id}: server ${s.name} plugs into unknown device "${s.switch}"`);
  for (const t of ex.tools) if (t.host && !names.has(t.host) && !devs.has(t.host)) errors.push(`example ${ex.id}: tool ${t.name} runs on unknown host "${t.host}"`);
  // Channel layout (block diagram).
  const L = ex.logical;
  if (L) {
    const cols = new Set(L.columns.map((c) => c.key)), ids = new Set();
    for (const b of L.blocks) {
      if (ids.has(b.id)) errors.push(`example ${ex.id}: duplicate block id ${b.id}`);
      ids.add(b.id);
      if (!cols.has(b.col)) errors.push(`example ${ex.id}: block ${b.id} in unknown column ${b.col}`);
      if ((b.row || 0) >= L.rows.length) errors.push(`example ${ex.id}: block ${b.id} row ${b.row} has no row label`);
      for (const s of (b.gap && b.gap.adviceSources) || []) if (!srcIds.has(s)) errors.push(`example ${ex.id}: block ${b.id} cites unknown source ${s}`);
      for (const r of b.refs || []) {
        const m = /^srv-(.+)$/.exec(r), t = /^tool-(\d+)$/.exec(r), nn = /^net-(?!p\d+$)(.+)$/.exec(r);
        if (m && !names.has(m[1])) errors.push(`example ${ex.id}: block ${b.id} refers to unknown server ${m[1]}`);
        if (t && !ex.tools[+t[1]]) errors.push(`example ${ex.id}: block ${b.id} refers to unknown tool index ${t[1]}`);
        if (nn && !devs.has(nn[1])) errors.push(`example ${ex.id}: block ${b.id} refers to unknown device ${nn[1]}`);
      }
    }
    for (const [a, b] of L.links) if (!ids.has(a) || !ids.has(b)) errors.push(`example ${ex.id}: flow ${a} -> ${b} uses an unknown block`);
    for (const [z, c] of Object.entries(L.zoneMap || {})) if (!cols.has(c)) errors.push(`example ${ex.id}: zoneMap ${z} -> unknown column ${c}`);
  }
}

// Tally for the docs.
const tally = { VERIFIED: 0, PARTIAL: 0, UNVERIFIED: 0 };
const count = (f) => f && f.status && tally[f.status]++;
for (const p of catalog.products) {
  count(p.description); count(p.deploymentModes);
  for (const c of p.components) { count(c.role); count(c.hw); count(c.colocate); }
  (p.ports || []).forEach(count); (p.capabilities || []).forEach(count);
}

// Sample notes: unique ids, known sources, known projects.
const exIds = new Set(examples.examples.map((e) => e.id)), noteIds = new Set();
for (const n of notes.notes) {
  if (noteIds.has(n.id)) errors.push(`note ${n.id}: duplicate id`);
  noteIds.add(n.id);
  if (!n.title || !n.body) errors.push(`note ${n.id}: title and body required`);
  for (const s of n.sources || []) if (!srcIds.has(s)) errors.push(`note ${n.id}: unknown source ${s}`);
  if (n.project && !exIds.has(n.project)) errors.push(`note ${n.id}: unknown project ${n.project}`);
}
for (const e of examples.examples) if (!["easy", "medium", "hard", "complex", "case"].includes(e.level || "case")) errors.push(`example ${e.id}: bad level ${e.level}`);
for (const [kind, list] of [["example", examples.examples], ["note", notes.notes]]) {
  for (const x of list) {
    if (!x.created || Number.isNaN(Date.parse(x.created))) errors.push(`${kind} ${x.id}: needs an ISO "created" time (it sets the card order)`);
    if (!x.createdBy) errors.push(`${kind} ${x.id}: needs "createdBy"`);
    if (Date.parse(x.created) > Date.now()) errors.push(`${kind} ${x.id}: "created" is in the future; new items would sort before it`);
  }
}

if (errors.length) {
  console.error("Validation FAILED:\n - " + errors.join("\n - "));
  process.exit(1);
}
const banner = "// GENERATED by tools/build-data.mjs from data/catalog.json and data/examples.json. Do not edit by hand.\n";
writeFileSync(join(root, "data/bundle.js"), banner + "window.SECSIM_DATA = " + JSON.stringify({ catalog, examples, notes }) + ";\n");
console.log(`OK: ${catalog.products.length} products, ${compIndex.size} components, ${examples.examples.length} examples, ${notes.notes.length} sample notes.`);
console.log(`Facts: ${tally.VERIFIED} VERIFIED, ${tally.PARTIAL} PARTIAL, ${tally.UNVERIFIED} UNVERIFIED. Wrote data/bundle.js`);
