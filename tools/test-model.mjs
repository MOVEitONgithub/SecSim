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
      logical: ex.logical ? JSON.parse(JSON.stringify(ex.logical)) : undefined,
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

  // Traffic paths: print and check hairpins / metrics.
  const T = {};
  for (const lane of ["current", "proposed"]) {
    T[lane] = M.trafficAnalysis(st, catalog, lane);
    for (const f of T[lane].flows) {
      if (verbose || f.hairpin) console.log(`  ${lane.padEnd(8)} ${f.id.padEnd(13)} hops=${f.hops} lat=${f.latency}ms tls=${f.inspections}${f.hairpin ? "  HAIRPIN at " + f.hairpin.label : ""}${f.unreachable ? "  UNREACHABLE" : ""}`);
      if (verbose) console.log("      " + f.path.map((n) => n.label + (n.inspect ? "[TLS]" : "")).join(" > "));
      assert(f.unreachable || (f.hops >= 0 && f.latency > 0), `${ex.id}/${lane}/${f.id}: metrics missing`);
    }
    console.log(`  ${lane} bypasses: ${T[lane].bypasses.map((b) => b.id).join(", ")} | pinning: ${T[lane].pinning.map((p) => p.entry.id).join(", ")}`);
  }
  const fl = (lane, id) => T[lane].flows.find((f) => f.id === id);
  if (ex.id === "onprem") {
    assert(fl("current", "remote-saas").hairpin, "onprem: full-tunnel VPN must hairpin at HQ (current)");
    assert(fl("proposed", "remote-saas").hairpin, "onprem: VPN kept in proposal, so the hairpin must remain (honesty)");
  }
  if (ex.id === "hybrid") {
    assert(fl("current", "remote-saas").hairpin, "hybrid: current full-tunnel VPN hairpins");
    assert(!fl("proposed", "remote-saas").hairpin, "hybrid: Prisma Access removes the SaaS hairpin");
    assert(fl("proposed", "remote-saas").latency < fl("current", "remote-saas").latency, "hybrid: proposed remote SaaS latency should be lower");
    assert(fl("proposed", "remote-cloud").hairpin, "hybrid: cloud app via service connection still hairpins through HQ");
    assert(T.proposed.pinning.some((p) => p.entry.id === "cs-sensor"), "hybrid: Falcon pinning entry expected");
  }
  if (ex.id === "cloud") {
    assert(!T.current.flows.some((f) => f.hairpin) && !T.proposed.flows.some((f) => f.hairpin), "cloud: no hairpins expected");
    assert(T.current.bypasses.some((b) => b.id === "no-remote-control"), "cloud: current remote users bypass all network controls");
  }

  // Block diagram (channel layout) and cabled deployment.
  for (const lane of ["current", "proposed"]) {
    const bm = M.blockModel(st, catalog, lane), dm = M.deployModel(st, catalog, lane);
    assert(bm.logical, `${ex.id}: example should use a channel layout`);
    const gaps = bm.blocks.filter((b) => b.gap);
    if (lane === "current") assert(gaps.every((b) => b.gapState === "open"), `${ex.id}: all gaps are open in the current lane`);
    else console.log(`  gaps closed in proposal: ${gaps.filter((b) => b.gapState === "addressed").map((b) => b.id).join(", ") || "none"} | open: ${gaps.filter((b) => b.gapState !== "addressed").map((b) => b.id).join(", ") || "none"}`);
    const ids = new Set(dm.items.map((i) => i.id));
    for (const it of dm.items) if (it.parent) assert(ids.has(it.parent), `${ex.id}/${lane}: ${it.id} links to missing ${it.parent}`);
    assert(dm.items.filter((i) => i.parent).length >= dm.items.length - 2, `${ex.id}/${lane}: almost every device should be connected`);
  }
  if (ex.id === "channels") {
    const bm = M.blockModel(st, catalog, "proposed"), g = (id) => bm.blocks.find((b) => b.id === id).gapState;
    assert(g("apigw") === "open", "channels: BOLA gap must stay open (no product fixes it)");
    assert(g("staff") === "addressed" && g("ad") === "addressed" && g("mail") === "addressed", "channels: EDR, identity and email DLP gaps closed");
    const dm = M.deployModel(st, catalog, "current"), it = (id) => dm.items.find((i) => i.id === id);
    assert(it("srv-DB-01").parent === "net-Data switch" && !it("srv-DB-01").inferred, "channels: DB-01 cabled to the data switch");
    assert(it("net-Data switch").parent === "net-Core switch", "channels: data switch uplinks to core switch");
    assert(it("endpoints").parent === "net-Access switch", "channels: endpoints on the access switch");
    assert(it("srv-WAF-01").chips.some((c) => c.id === "tool-0"), "channels: WAF tool shown on WAF-01");
  }

  // Learning projects: each level teaches what its card promises.
  const lv = ex.level, nProd = ex.proposed.products.length, gapsOpen = M.blockModel(st, catalog, "proposed").blocks.filter((b) => b.gap && b.gapState !== "addressed").length;
  assert(["easy", "medium", "hard", "complex", "case"].includes(lv), `${ex.id}: level must be set`);
  if (lv === "easy") assert(nProd === 1 && gapsOpen === 0, `${ex.id}: easy = one product, every gap closes`);
  if (lv === "complex") assert(nProd >= 5 && ex.logical.rows.length >= 5, `${ex.id}: complex = 5+ products and 5+ channels`);
  if (lv !== "case") assert(typeof ex.goal === "string" && ex.goal.length > 20, `${ex.id}: learning goal needed`);
  const hostWorst = (n) => (hw.hosts.find((h) => h.server.name === n) || {}).worst;
  if (ex.id === "medium-law") assert(hostWorst("ESX-01") === "below-rec", "medium-law: ESX-01 should be amber (below recommended)");
  if (ex.id === "medium-remote") {
    assert(fl("current", "remote-saas").hairpin && !fl("proposed", "remote-saas").hairpin, "medium-remote: Prisma Access removes the VPN hairpin");
  }
  if (ex.id === "hard-logistics") assert(hostWorst("ESX-01") === "exceeds" && hostWorst("UTIL-01") === "exceeds", "hard-logistics: Panorama and Broker VM placements must fail");
  if (ex.id === "hard-health") {
    assert(fl("proposed", "office-dc").hairpin, "hard-health: SmartEdge private-network hairpin");
    assert(hostWorst("HV-01") === "exceeds", "hard-health: ZTNA connector on Hyper-V must be flagged");
    assert(T.proposed.pinning.some((q) => q.entry.id === "cs-sensor"), "hard-health: Falcon pinning entry expected");
  }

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
