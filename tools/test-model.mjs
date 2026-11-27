// Runs every example company through every scenario and the hardware check.
// Usage (from the project root):  node tools/test-model.mjs [--verbose]
// Exits non-zero if an assertion fails. Run node tools/build-data.mjs first.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const M = require(join(root, "js/model.js"));
const ctx = { window: {} };
vm.runInNewContext(readFileSync(join(root, "data/bundle.js"), "utf8"), ctx);
const { catalog, examples } = ctx.window.SECSIM_DATA;
const verbose = process.argv.includes("--verbose");

export function stateFromExample(ex) {
  return {
    customer: {
      company: ex.company,
      zones: { dmz: ex.zones.includes("dmz"), internal: ex.zones.includes("internal"), cloud: ex.zones.includes("cloud") },
      servers: ex.servers.map((s) => ({ ...s })), network: ex.network.map((n) => ({ ...n })), tools: ex.tools.map((t) => ({ ...t })),
    },
    proposed: { products: [...ex.proposed.products], components: JSON.parse(JSON.stringify(ex.proposed.components)), placement: { ...ex.proposed.placement } },
    includeUnverified: false,
  };
}

let failed = 0;
const assert = (cond, msg) => { if (!cond) { failed++; console.error("  ASSERT FAILED: " + msg); } };

for (const ex of examples.examples) {
  const st = stateFromExample(ex);
  console.log(`\n=== ${ex.label}: ${ex.company}`);
  const out = {};
  for (const sc of catalog.scenarios) {
    const cur = M.evaluate(st, catalog, "current", sc);
    const prop = M.evaluate(st, catalog, "proposed", sc);
    out[sc.id] = { cur, prop };
    console.log(`  [${sc.id}] current: ${cur.verdict.kind.padEnd(8)} proposed: ${prop.verdict.kind.padEnd(8)} -> ${M.compare(cur, prop)}`);
    if (verbose) for (const lane of [cur, prop]) lane.results.forEach((r, i) =>
      console.log(`      ${lane.lane[0]}${i + 1} ${r.outcome.padEnd(11)} ${r.provider ? r.provider.label + " [" + r.provider.status + "]" : r.note || ""}`));
    // Fairness invariant: proposed keeps all current tools, so it can never be weaker.
    const rank = { missed: 0, partial: 1, detected: 2, blocked: 3 };
    assert(rank[prop.verdict.kind] >= rank[cur.verdict.kind], `${ex.id}/${sc.id}: proposed weaker than current`);
  }
  const hw = M.hardwareCheck(st, catalog);
  for (const h of hw.hosts) {
    console.log(`  host ${h.server.name}: ${h.worst} (${h.comps.map((x) => x.c.id).join(", ")})`);
    if (verbose) h.issues.forEach((i) => console.log(`      - ${i.level}: ${i.text}`));
  }
  hw.unplaced.forEach((x) => console.log(`  UNPLACED: ${x.c.id}`));
  hw.products.forEach((p) => console.log(`  product ${p.p.id}: ${p.kind}`));
  assert(hw.unplaced.length === 0, `${ex.id}: every on-prem component should be placed`);
  M.blockModel(st, catalog, "proposed"); M.deployModel(st, catalog, "proposed");

  if (ex.id === "onprem") assert(hw.hosts.find((h) => h.server.name === "ESX-02").worst === "exceeds", "onprem: ESX-02 should be flagged as exceeding");
  if (ex.id === "hybrid") assert(out.ransomware.cur.verdict.kind === "blocked", "hybrid: current EDR should already block ransomware");
}

// The "include UNVERIFIED" toggle must only ever add capabilities.
const st = stateFromExample(examples.examples[0]);
const a = M.laneControls(st, catalog, "proposed").length;
st.includeUnverified = true;
assert(M.laneControls(st, catalog, "proposed").length >= a, "include-unverified must not remove controls");

console.log(failed ? `\n${failed} assertion(s) FAILED` : "\nAll assertions passed.");
process.exit(failed ? 1 : 0);
