// SecSim model: pure functions (no DOM). Used by the browser app and by tools/test-model.mjs.
// Everything here works on (state, catalog) and returns plain data.
(function (root) {
  "use strict";

  var RANK = { blocked: 3, detected: 2, partial: 1 };
  var STATUS_RANK = { VERIFIED: 3, PARTIAL: 2, UNVERIFIED: 1 };
  var HYPERVISOR = /esxi|hyper-v|kvm|nutanix|proxmox/i;
  var HYPER_TOKENS = ["VMware ESXi", "Hyper-V", "KVM", "Nutanix"];
  var CLOUD_TOKENS = ["AWS", "Azure", "GCP", "OCI", "Alibaba"];

  function index(cat) {
    if (cat.__idx) return cat.__idx;
    var products = {}, comps = {};
    cat.products.forEach(function (p) {
      products[p.id] = p;
      p.components.forEach(function (c) { comps[c.id] = { c: c, p: p }; });
    });
    Object.defineProperty(cat, "__idx", { value: { products: products, comps: comps }, enumerable: false });
    return cat.__idx;
  }

  function defaultComponents(p) {
    return p.components.filter(function (c) { return !c.optional; }).map(function (c) { return c.id; });
  }

  // Components of the selected products that are switched on.
  function selectedComps(state, cat) {
    var idx = index(cat), out = [];
    (state.proposed.products || []).forEach(function (pid) {
      var p = idx.products[pid];
      if (!p) return;
      var on = state.proposed.components[pid] || defaultComponents(p);
      p.components.forEach(function (c) { if (on.indexOf(c.id) >= 0) out.push({ c: c, p: p }); });
    });
    return out;
  }

  // All controls available in a lane, as "providers" of capabilities.
  // Current tools appear in BOTH lanes (assumption: the proposal adds to, not replaces, current tools).
  function laneControls(state, cat, lane) {
    var out = [];
    (state.customer.tools || []).forEach(function (t, i) {
      var g = cat.genericControls[t.category];
      if (!g || !g.caps) return;
      if (lane === "proposed" && t.retired) return;
      g.caps.forEach(function (cp) {
        out.push({ cap: cp.cap, outcome: cp.outcome, label: t.name || g.label, nodeId: "tool-" + i, kind: "current",
          status: "UNVERIFIED", assumed: true, note: "Assumed for a typical " + g.label + ". " + (cp.note || ""), sources: [] });
      });
    });
    if (lane === "proposed") {
      var on = {};
      selectedComps(state, cat).forEach(function (x) { on[x.c.id] = x; });
      selectedComps(state, cat).map(function (x) { return x.p; })
        .filter(function (p, i, a) { return a.indexOf(p) === i; })
        .forEach(function (p) {
          (p.capabilities || []).forEach(function (cap) {
            var hit = [].concat(cap.component).filter(function (id) { return on[id]; })[0];
            if (!hit) return;
            if (cap.status === "UNVERIFIED" && !state.includeUnverified) return;
            if (cap.requires && cap.requires.toolCategories && !activeTool(state, lane, cap.requires.toolCategories)) return;
            out.push({ cap: cap.cap, outcome: cap.outcome, label: on[hit].c.name, product: p.name, nodeId: "comp-" + hit,
              kind: "proposed", status: cap.status, note: cap.note || "", sources: cap.sources || [] });
          });
        });
    }
    return out;
  }

  // Is a current tool of one of these categories active in this lane?
  function activeTool(state, lane, categories) {
    return (state.customer.tools || []).some(function (t) {
      return categories.indexOf(t.category) >= 0 && !(lane === "proposed" && t.retired);
    });
  }

  function better(a, b) {
    if (!b) return a;
    if (RANK[a.outcome] !== RANK[b.outcome]) return RANK[a.outcome] > RANK[b.outcome] ? a : b;
    return STATUS_RANK[a.status] >= STATUS_RANK[b.status] ? a : b;
  }

  // mode "chain" (default): a block stops the attack, later steps are not reached.
  // mode "channels": every step is an independent attempt (e.g. several exfiltration channels).
  function evaluate(state, cat, lane, scenario) {
    var controls = laneControls(state, cat, lane), stopped = false, channels = scenario.mode === "channels";
    var results = scenario.steps.map(function (step) {
      if (stopped) return { step: step, outcome: "not-reached" };
      var bypassNote = null;
      var cands = controls.filter(function (c) {
        if (step.caps.indexOf(c.cap) < 0) return false;
        if (step.bypass && step.bypass.caps.indexOf(c.cap) >= 0 && activeTool(state, lane, [step.bypass.toolCategory])) { bypassNote = step.bypass.text; return false; }
        return true;
      });
      var best = null;
      cands.forEach(function (c) { best = better(c, best); });
      if (!best) return { step: step, outcome: "missed", note: bypassNote || step.missNote, others: [] };
      if (best.outcome === "blocked" && !channels) stopped = true;
      return { step: step, outcome: best.outcome, provider: best, bypassNote: bypassNote, others: cands.filter(function (c) { return c !== best; }) };
    });
    return { lane: lane, results: results, verdict: channels ? channelVerdict(results) : verdict(results) };
  }

  function channelVerdict(results) {
    var leaks = results.filter(function (r) { return r.outcome !== "blocked"; });
    var n = results.length, b = n - leaks.length;
    var names = leaks.map(function (r) { return r.step.label.replace(/^Channel \d+: /, ""); });
    if (!leaks.length) return { kind: "blocked", stepIndex: 0, channels: true, text: "All " + n + " channels blocked." };
    if (leaks.every(function (r) { return r.outcome === "detected"; })) return { kind: "detected", stepIndex: -1, channels: true, text: b + " of " + n + " channels blocked; the rest are detected but not stopped (" + names.join("; ") + ")." };
    if (b > 0) return { kind: "partial", stepIndex: -1, channels: true, text: b + " of " + n + " channels blocked. Data can still leave via: " + names.join("; ") + "." };
    if (leaks.some(function (r) { return r.outcome !== "missed"; })) return { kind: "partial", stepIndex: -1, channels: true, text: "No channel reliably blocked; some may be caught depending on configuration." };
    return { kind: "missed", stepIndex: -1, channels: true, text: "Missed: data can leave via every channel tried." };
  }

  function verdict(results) {
    function first(o) { for (var i = 0; i < results.length; i++) if (results[i].outcome === o) return { i: i, r: results[i] }; return null; }
    var b = first("blocked"), d = first("detected"), p = first("partial");
    if (b) return { kind: "blocked", stepIndex: b.i, text: "Stopped at step " + (b.i + 1) + " (" + b.r.step.label + ") by " + b.r.provider.label + "." };
    if (d) return { kind: "detected", stepIndex: d.i, text: "Not stopped, but detected at step " + (d.i + 1) + " by " + d.r.provider.label + "." };
    if (p) return { kind: "partial", stepIndex: p.i, text: "Possibly caught at step " + (p.i + 1) + " by " + p.r.provider.label + " (depends on configuration); otherwise it succeeds." };
    return { kind: "missed", stepIndex: -1, text: "Missed: no modelled control in this lane addresses any step." };
  }

  // Plain-language comparison for the proposed lane. Honest by construction.
  function compare(cur, prop) {
    var c = cur.verdict, p = prop.verdict;
    if (c.channels) {
      var cb = cur.results.filter(function (r) { return r.outcome === "blocked"; }).length;
      var pb = prop.results.filter(function (r) { return r.outcome === "blocked"; }).length;
      if (cb === cur.results.length) return "Already caught by the current architecture: every channel is blocked.";
      if (pb > cb) return "Improvement: " + pb + " of " + prop.results.length + " channels blocked (current: " + cb + ")." + (pb < prop.results.length ? " Gaps remain." : "");
      if (cb > 0 && pb === cb) return "Current architecture already blocks " + cb + " channel(s); the proposal adds no further blocks.";
      return pb === cb ? "No difference between current and proposed for this scenario." : "Same or weaker outcome. Review the selection.";
    }
    if (c.kind === "blocked") {
      if (p.kind === "blocked" && p.stepIndex < c.stepIndex) return "Already caught by the current architecture. The proposed design stops it earlier (step " + (p.stepIndex + 1) + " instead of " + (c.stepIndex + 1) + ").";
      return "Already caught by the current architecture. The proposed design adds no better outcome for this scenario.";
    }
    if (p.kind === "blocked") return "Improvement: the current architecture does not stop this attack; the proposed one does.";
    if (RANK[p.kind] > (RANK[c.kind] || 0)) return "Partial improvement: better visibility, but the attack is not stopped.";
    if (p.kind === c.kind) return "No difference between current and proposed for this scenario.";
    return "Same or weaker outcome. Review the selection.";
  }

  // ---------- Hardware check ----------
  function sum(list, tier, key) {
    var total = 0, unknown = [];
    list.forEach(function (x) {
      var hw = x.c.hw, v = hw && hw[tier] ? hw[tier][key] : null;
      if (v == null) unknown.push(x.c.name); else total += v;
    });
    return { total: total, unknown: unknown };
  }

  function matchOs(osList, text) {
    var t = (text || "").toLowerCase();
    return osList.filter(function (o) { return t.indexOf(o.toLowerCase()) >= 0; });
  }

  function hardwareCheck(state, cat) {
    var sel = selectedComps(state, cat);
    var onprem = sel.filter(function (x) { return x.c.placement === "onprem"; });
    var placement = state.proposed.placement || {};
    var servers = state.customer.servers || [];
    var hosts = {}, unplaced = [];
    servers.forEach(function (s) { hosts[s.name] = { server: s, comps: [], isNew: false }; });
    onprem.forEach(function (x) {
      var h = placement[x.c.id];
      if (h === "__new__") { hosts["new:" + x.c.id] = { server: { name: "New host for " + x.c.name, zone: effZone(zonesOf(state), x.c.zone === "perimeter" ? "internal" : x.c.zone), os: "" }, comps: [x], isNew: true }; }
      else if (h && hosts[h]) hosts[h].comps.push(x);
      else unplaced.push(x);
    });

    var hostResults = Object.keys(hosts).map(function (k) {
      var H = hosts[k], s = H.server, issues = [];
      if (!H.comps.length) return null;
      var req = {};
      ["cpu", "ramGB", "diskGB"].forEach(function (m) {
        var mn = sum(H.comps, "min", m), rc = sum(H.comps, "rec", m);
        req[m] = { min: mn.total, rec: rc.total, unknown: mn.unknown };
        if (H.isNew) return;
        var have = Number(s[m]);
        var label = { cpu: "CPU cores", ramGB: "RAM (GB)", diskGB: "Disk (GB)" }[m];
        if (!isFinite(have) || s[m] === "" || s[m] == null) issues.push({ level: "unknown", text: label + ": not entered for this host." });
        else if (mn.total > have) issues.push({ level: "exceeds", text: label + ": documented minimum " + mn.total + " exceeds the " + have + " available." });
        else if (rc.total > have) issues.push({ level: "below-rec", text: label + ": fits the minimum (" + mn.total + ") but is below the recommended " + rc.total + " (have " + have + ")." });
        if (mn.unknown.length) issues.push({ level: "unknown", text: label + ": not published for " + mn.unknown.join(", ") + " (Unverified)." });
      });
      // OS / platform check
      var isHyper = HYPERVISOR.test(s.os || ""), isCloud = s.zone === "cloud";
      H.comps.forEach(function (x) {
        var os = (x.c.hw && x.c.hw.os) || [];
        if (H.isNew || !os.length) return;
        var appliance = os.every(function (o) { return HYPER_TOKENS.concat(CLOUD_TOKENS).some(function (t) { return o.indexOf(t) >= 0; }); });
        if (isHyper) {
          var hv = matchOs(os.filter(function (o) { return HYPER_TOKENS.some(function (t) { return o.indexOf(t) >= 0; }); }), s.os);
          if (!hv.length && appliance) issues.push({ level: "exceeds", text: x.c.name + ": hypervisor \"" + s.os + "\" is not in the documented list (" + os.join(", ") + ")." });
          else if (!hv.length) issues.push({ level: "info", text: x.c.name + ": runs as a guest VM. Install a documented guest OS: " + os.filter(function (o) { return !HYPER_TOKENS.concat(CLOUD_TOKENS).some(function (t) { return o.indexOf(t) >= 0; }); }).join(", ") + "." });
        } else if (isCloud) {
          issues.push({ level: "info", text: x.c.name + ": on a cloud instance, deploy it as its own instance or image of the documented size. Do not install it alongside the workload." });
        } else if (appliance) {
          issues.push({ level: "exceeds", text: x.c.name + ": needs a hypervisor (" + os.join(", ") + "), but the host OS is \"" + (s.os || "not entered") + "\"." });
        } else if (!matchOs(os, s.os).length) {
          issues.push({ level: "below-rec", text: x.c.name + ": host OS \"" + (s.os || "not entered") + "\" is not in the documented list (" + os.join(", ") + ")." });
        }
      });
      // Co-location: only matters when components share one OS (not separate VMs on a hypervisor).
      if (H.comps.length > 1 && !isHyper && !H.isNew) {
        for (var i = 0; i < H.comps.length; i++) for (var j = i + 1; j < H.comps.length; j++) {
          var a = H.comps[i].c, b = H.comps[j].c;
          var forb = (a.colocate && a.colocate.forbidden || []).indexOf(b.id) >= 0 || (b.colocate && b.colocate.forbidden || []).indexOf(a.id) >= 0;
          var allow = (a.colocate && a.colocate.allowed || []).indexOf(b.id) >= 0 || (b.colocate && b.colocate.allowed || []).indexOf(a.id) >= 0;
          if (forb) issues.push({ level: "exceeds", text: "Co-location of " + a.name + " and " + b.name + " is documented as NOT allowed." });
          else if (!allow) issues.push({ level: "below-rec", text: "Co-location of " + a.name + " and " + b.name + " on one OS is not documented by the vendor. Treat it as your own design decision." });
        }
      }
      if (H.comps.length > 1 && isHyper) issues.push({ level: "info", text: "On a hypervisor, each component runs as its own VM; requirements are summed against the host's spare capacity." });
      var worst = issues.reduce(function (w, x) { var r = { exceeds: 3, "below-rec": 2, unknown: 1, info: 0 }; return r[x.level] > r[w] ? x.level : w; }, "info");
      return { key: k, server: s, isNew: H.isNew, comps: H.comps, req: req, issues: issues, worst: H.isNew ? "new" : worst };
    }).filter(Boolean);

    // Per-product summary.
    var products = {};
    sel.forEach(function (x) { products[x.p.id] = products[x.p.id] || { p: x.p, comps: [] }; products[x.p.id].comps.push(x); });
    var productResults = Object.keys(products).map(function (pid) {
      var P = products[pid], problems = [], unknowns = [];
      P.comps.forEach(function (x) {
        if (x.c.placement !== "onprem") return;
        if (unplaced.indexOf(x) >= 0) problems.push({ level: "below-rec", text: x.c.name + " is not placed on a host yet." });
        var hr = hostResults.filter(function (h) { return h.comps.indexOf(x) >= 0; })[0];
        if (hr && hr.worst === "exceeds") problems.push({ level: "exceeds", text: x.c.name + " on " + hr.server.name + ": a documented requirement exceeds what the host has." });
        if (hr && hr.worst === "below-rec") problems.push({ level: "below-rec", text: x.c.name + " on " + hr.server.name + ": fits the documented minimum, but is below recommended or uses undocumented co-location. See the host." });
        if (!x.c.hw || x.c.hw.status === "UNVERIFIED" || !x.c.hw.min) unknowns.push(x.c.name);
        else if (x.c.hw.status === "PARTIAL") unknowns.push(x.c.name + " (partial)");
      });
      var hasOnprem = P.comps.some(function (x) { return x.c.placement === "onprem"; });
      var kind = problems.some(function (x) { return x.level === "exceeds"; }) ? "warn" : problems.length ? "belowrec" : unknowns.length ? "unknown" : hasOnprem ? "fit" : "none";
      return { p: P.p, kind: kind, problems: problems, unknowns: unknowns, hasOnprem: hasOnprem };
    });
    return { hosts: hostResults, unplaced: unplaced, products: productResults,
      agents: sel.filter(function (x) { return x.c.placement === "endpoint"; }) };
  }

  // ---------- Diagram models ----------
  function zonesOf(state) {
    var z = state.customer.zones || {};
    return { dmz: !!z.dmz, cloud: !!z.cloud, internal: z.internal !== false };
  }
  // Where a component is drawn/hosted, given which zones the customer actually has.
  function effZone(z, zone) {
    if (zone === "internal" && !z.internal) return z.cloud ? "cloud" : "perimeter";
    if (zone === "dmz" && !z.dmz) return z.internal ? "internal" : "cloud";
    return zone;
  }

  function toolItems(state, cat, zone, lane) {
    var out = [];
    (state.customer.tools || []).forEach(function (t, i) {
      var g = cat.genericControls[t.category];
      if (lane === "proposed" && t.retired) return;
      if (g && g.zone === zone) out.push({ id: "tool-" + i, label: t.name || g.label, sub: "Current: " + g.label, kind: "tool" });
    });
    return out;
  }

  function compItems(state, cat, zone, placements) {
    var z = zonesOf(state);
    return selectedComps(state, cat).filter(function (x) {
      return placements.indexOf(x.c.placement) >= 0 && effZone(z, x.c.zone) === zone;
    }).map(function (x) {
      return { id: "comp-" + x.c.id, label: x.c.name, sub: x.p.name, kind: "prod", status: x.c.role && x.c.role.status };
    });
  }

  // Remote users sit on the Internet side; drawn only when the customer has them.
  function remoteItem(state, cat) {
    if (!cat.network || !netParams(state, cat).remoteUsers) return [];
    return [{ id: "remote-users", label: "Remote users", sub: "Home / travelling", kind: "zone", chips: [] }];
  }

  function blockModel(state, cat, lane) {
    if (state.customer.logical && (state.customer.logical.blocks || []).length) return logicalModel(state, cat, lane);
    var z = zonesOf(state), servers = state.customer.servers || [], net = state.customer.network || [];
    var prop = lane === "proposed";
    function srv(zone, label) {
      var list = servers.filter(function (s) { return s.zone === zone; });
      return list.length ? [{ id: "servers-" + zone, label: label, sub: list.map(function (s) { return s.name; }).join(", "), kind: "srv" }] : [];
    }
    var cols = [
      { key: "internet", label: "Internet", items: [{ id: "internet", label: "Internet", sub: "Senders, websites, attackers", kind: "zone" }].concat(remoteItem(state, cat)) },
      { key: "perimeter", label: "Perimeter", items: net.filter(function (n) { return n.zone === "perimeter" && n.type !== "switch"; }).map(function (n, i) { return { id: "net-p" + i, label: n.name, sub: n.type, kind: "net" }; })
        .concat(toolItems(state, cat, "perimeter", lane), prop ? compItems(state, cat, "perimeter", ["onprem", "appliance"]) : []) }
    ];
    if (z.dmz) cols.push({ key: "dmz", label: "DMZ", items: srv("dmz", "DMZ servers") });
    if (z.internal) cols.push({ key: "internal", label: "Internal", items: srv("internal", "Internal servers").concat(toolItems(state, cat, "internal", lane), prop ? compItems(state, cat, "internal", ["onprem", "appliance"]) : []) });
    cols.push({ key: "endpoint", label: "Endpoints", items: [{ id: "endpoints", label: "User endpoints", sub: "Laptops / desktops", kind: "zone" }].concat(toolItems(state, cat, "endpoint", lane), prop ? compItems(state, cat, "endpoint", ["endpoint"]) : []) });
    var cloudItems = srv("cloud", "Cloud workloads").concat(toolItems(state, cat, "cloud", lane), z.internal ? [] : toolItems(state, cat, "internal", lane),
      prop ? compItems(state, cat, "cloud", ["cloud", "onprem"]) : []);
    return { cols: cols, cloud: (z.cloud || cloudItems.length) ? { key: "cloud", label: "Cloud / SaaS", items: cloudItems } : null, flow: true };
  }

  // ---------- Block diagram, channel layout (columns x rows, explicit flows, gap notes) ----------
  // Used when the customer has a `logical` definition (all examples do). Gaps are customer
  // assumptions; in the proposed lane a gap counts as addressed only when a selected product
  // provides one of the gap's capabilities (same rules as the attack model, incl. UNVERIFIED toggle).
  function logicalModel(state, cat, lane) {
    var L = state.customer.logical, prop = lane === "proposed", z = zonesOf(state);
    var controls = laneControls(state, cat, lane), tools = state.customer.tools || [];
    var attached = {};
    var blocks = L.blocks.map(function (b) {
      var o = { id: b.id, label: b.label, col: b.col, row: b.row || 0, slot: b.slot || 0, refs: (b.refs || []).slice(), gap: b.gap && b.gap.text ? b.gap : null, chips: [] };
      o.retired = prop && o.refs.some(function (r) { var m = /^tool-(\d+)$/.exec(r); return m && tools[+m[1]] && tools[+m[1]].retired; });
      if (o.gap) {
        var caps = o.gap.caps || [], seen = {};
        var fixes = prop ? controls.filter(function (c) {
          if (c.kind !== "proposed" || caps.indexOf(c.cap) < 0 || seen[c.nodeId]) return false;
          seen[c.nodeId] = true; return true;
        }) : [];
        o.gapState = fixes.length ? "addressed" : "open";
        o.fixes = fixes.map(function (f) { attached[f.nodeId] = true; return { id: f.nodeId, label: f.label, product: f.product, status: f.status, note: f.note, sources: f.sources, cap: f.cap }; });
        o.chips = o.fixes;
      }
      return o;
    });
    var support = [];
    if (prop) selectedComps(state, cat).forEach(function (x) {
      if (attached["comp-" + x.c.id]) return;
      var phys = x.c.placement === "endpoint" ? "endpoint" : x.c.placement === "cloud" ? "cloud" : effZone(z, x.c.zone);
      support.push({ id: "comp-" + x.c.id, label: x.c.name, product: x.p.name, col: (L.zoneMap || {})[phys] || L.columns[L.columns.length - 1].key,
        status: x.c.role && x.c.role.status, placement: x.c.placement });
    });
    return { logical: true, title: L.title || "", columns: L.columns, rows: L.rows || [], zoneMap: L.zoneMap || {}, blocks: blocks,
      links: (L.links || []).filter(function (l) { return l && l[0] && l[1]; }), caption: L.caption || "", support: support, lane: lane };
  }

  // ---------- Deployment diagram: physical devices and how they are cabled ----------
  // Each item gets a `parent` (the device it plugs into). Explicit `uplink` (devices),
  // `switch` (servers) and `host` (tools) fields win; otherwise sensible defaults are used and
  // the link is flagged `inferred` so the UI can say so.
  function deployModel(state, cat, lane) {
    var z = zonesOf(state), servers = state.customer.servers || [], net = state.customer.network || [];
    var prop = lane === "proposed", sel = prop ? selectedComps(state, cat) : [];
    var placement = state.proposed.placement || {}, tools = state.customer.tools || [];
    var items = [], byName = {};
    function chip(x) { return { id: "comp-" + x.c.id, label: x.c.name, kind: "prod", status: x.c.hw ? x.c.hw.status : x.c.role.status }; }
    function add(it) { it.chips = it.chips || []; items.push(it); return it; }

    add({ id: "internet", label: "Internet", sub: "ISP uplink", kind: "zone", zone: "internet" });
    var vpnOn = tools.some(function (t) { return t.category === "vpn" && !(prop && t.retired); });
    remoteItem(state, cat).forEach(function (r) { add({ id: r.id, label: r.label, sub: r.sub, kind: "zone", zone: "internet", parent: "internet", dashed: true, linkLabel: vpnOn ? "VPN over Internet" : "Internet" }); });

    // Network devices (ids match blockModel / trafficAnalysis).
    var pIdx = 0;
    var ngfw = prop ? sel.filter(function (x) { return x.c.placement === "appliance"; })[0] : null, replaced = false;
    net.forEach(function (n) {
      var id = n.zone === "perimeter" && n.type !== "switch" ? "net-p" + (pIdx++) : "net-" + n.name;
      var it = add({ id: id, label: n.name, sub: n.type, kind: "net", zone: n.zone, uplinkName: n.uplink, netType: n.type, devName: n.name });
      byName[n.name] = id;
      if (ngfw && !replaced && n.type === "firewall" && n.zone === "perimeter") {
        replaced = true;
        it.label = ngfw.c.name; it.sub = "replaces " + n.name; it.kind = "appliance"; it.chips = [chip(ngfw)];
      }
    });
    function first(pred) { var n = net.filter(pred)[0]; return n ? byName[n.name] : null; }
    var router = first(function (n) { return n.zone === "perimeter" && n.type === "router"; });
    var fw = first(function (n) { return n.zone === "perimeter" && n.type === "firewall"; });
    var edge = fw || router || "internet";
    function zoneSwitch(zone) { return first(function (n) { return n.zone === zone && n.type === "switch"; }); }
    function cloudGw() { return first(function (n) { return n.zone === "cloud"; }); }
    if (ngfw && !replaced) { add({ id: "appl-" + ngfw.c.id, label: ngfw.c.name, sub: "new perimeter appliance", kind: "appliance", zone: "perimeter", parent: router || "internet", chips: [chip(ngfw)] }); edge = "appl-" + ngfw.c.id; }

    // Default parents for devices without an explicit uplink.
    items.forEach(function (it) {
      if (it.kind !== "net" && it.kind !== "appliance") return;
      if (it.parent) return;
      var up = it.uplinkName && (it.uplinkName === "Internet" ? "internet" : byName[it.uplinkName]);
      if (up && up !== it.id) { it.parent = up; return; }
      it.inferred = true;
      var t = it.netType, zn = it.zone;
      if (zn === "cloud") it.parent = "internet";
      else if (zn === "perimeter" && t === "router") it.parent = "internet";
      else if (zn === "perimeter" && t === "firewall") it.parent = router || "internet";
      else if (t === "switch" && zn === "internal") { var core = zoneSwitch("internal"); it.parent = core && core !== it.id ? core : edge; }
      else it.parent = edge;
      if (it.parent === it.id) it.parent = "internet";
    });

    // Servers (with assigned components and hosted tools).
    function hostedTools(name) {
      return tools.map(function (t, i) { return { t: t, i: i }; }).filter(function (o) { return o.t.host === name && !(prop && o.t.retired); })
        .map(function (o) { return { id: "tool-" + o.i, label: o.t.name, kind: "tool" }; });
    }
    servers.forEach(function (s) {
      var sw = s.switch && byName[s.switch];
      var par = sw || (s.zone === "cloud" ? (cloudGw() || "internet") : (zoneSwitch(s.zone) || (s.zone === "dmz" ? zoneSwitch("internal") : null) || edge));
      byName[s.name] = "srv-" + s.name;
      add({ id: "srv-" + s.name, label: s.name, sub: [s.role, s.cpu + "c / " + s.ramGB + " GB / " + s.diskGB + " GB", s.os].filter(Boolean).join(" · "), kind: "host", zone: s.zone,
        parent: par, inferred: !sw, dashed: s.zone === "cloud" && par === "internet",
        chips: hostedTools(s.name).concat(sel.filter(function (x) { return x.c.placement === "onprem" && placement[x.c.id] === s.name; }).map(chip)) });
    });
    // Tools hosted on a network device appear on that device.
    items.forEach(function (it) { if (it.kind === "net") it.chips = it.chips.concat(hostedTools(it.devName)); });

    sel.filter(function (x) { return x.c.placement === "onprem" && placement[x.c.id] === "__new__"; }).forEach(function (x) {
      var zn = effZone(z, x.c.zone === "perimeter" ? "internal" : x.c.zone);
      add({ id: "new-" + x.c.id, label: "New host (to provision)", sub: x.c.hw && x.c.hw.min ? "needs " + [x.c.hw.min.cpu + "c", x.c.hw.min.ramGB + " GB", x.c.hw.min.diskGB + " GB"].join(" / ") + " min" : "size unverified",
        kind: "newhost", zone: zn, parent: zn === "cloud" ? (cloudGw() || "internet") : (zoneSwitch(zn) || edge), inferred: true, dashed: true, linkLabel: "planned", chips: [chip(x)] });
    });

    // Current tools without a host: grouped per zone, hung off the device that most likely carries them.
    function looseTools(zone) {
      return tools.map(function (t, i) { return { t: t, i: i }; }).filter(function (o) {
        var g = cat.genericControls[o.t.category];
        return g && g.zone === zone && !o.t.host && !(prop && o.t.retired);
      }).map(function (o) { return { id: "tool-" + o.i, label: o.t.name, kind: "tool" }; });
    }
    var pt = looseTools("perimeter");
    if (pt.length) add({ id: "tools-perimeter", label: "Current perimeter tools", sub: "exact device not recorded", kind: "toolbox", zone: "perimeter", parent: edge, dashed: true, linkLabel: "runs on / beside", chips: pt });
    var it2 = looseTools("internal");
    if (it2.length) add({ id: "tools-internal", label: "Current internal tools", sub: "exact host not recorded", kind: "toolbox", zone: z.internal ? "internal" : "cloud",
      parent: z.internal ? (zoneSwitch("internal") || edge) : "internet", dashed: true, chips: it2 });

    // Endpoints plug into the access switch (or the first internal switch); remote-only companies reach the Internet from home.
    var access = first(function (n) { return n.zone === "internal" && n.type === "switch" && /access/i.test(n.name); }) || zoneSwitch("internal");
    add({ id: "endpoints", label: z.internal ? "Staff endpoints" : "Staff laptops (at home)", sub: "agents installed per device", kind: "host", zone: "endpoint",
      parent: z.internal ? (access || edge) : "internet", inferred: !(access && /access/i.test(access)), dashed: !z.internal, linkLabel: z.internal ? "" : "home broadband",
      chips: looseTools("endpoint").concat(sel.filter(function (x) { return x.c.placement === "endpoint"; }).map(chip)) });

    var cchips = looseTools("cloud").concat(sel.filter(function (x) { return x.c.placement === "cloud"; }).map(chip));
    if (cchips.length) add({ id: "cloud-services", label: "SaaS / vendor cloud services", sub: "tenants, no customer hardware", kind: "toolbox", zone: "cloud", parent: "internet", dashed: true, linkLabel: "TLS over Internet", chips: cchips });

    var unplaced = sel.filter(function (x) { return x.c.placement === "onprem" && !placement[x.c.id]; });
    if (unplaced.length) add({ id: "unplaced", label: "Not yet placed", sub: "assign a host in Hardware check", kind: "unplaced", zone: "perimeter", chips: unplaced.map(chip) });

    var names = { internet: "Internet", cloud: "Cloud", perimeter: "Perimeter", dmz: "DMZ", internal: "Internal network", endpoint: "Endpoints" };
    var bands = ["internet", "cloud", "perimeter", "dmz", "internal", "endpoint"].filter(function (k) { return items.some(function (i) { return i.zone === k; }); })
      .map(function (k) { return { key: k, label: names[k] }; });
    // Back-compat: also expose zone columns for older callers.
    return { deploy: true, graph: true, items: items, bands: bands };
  }

  // ---------- Traffic paths: hairpins, hops, latency, TLS inspection points, bypasses, pinning ----------
  // A routing MODEL. Every path is built from the customer's inputs plus documented product
  // behaviour (catalog.network). Latency values are ASSUMED inputs, never measurements.
  function netParams(state, cat) {
    var P = {}, s = state.net || {};
    ((cat.network && cat.network.params) || []).forEach(function (p) {
      var v = s[p.id] !== undefined && s[p.id] !== null && s[p.id] !== "" ? s[p.id] : p.default;
      P[p.id] = p.type === "number" ? Number(v) : v;
    });
    return P;
  }

  function trafficAnalysis(state, cat, lane) {
    var NET = cat.network, P = netParams(state, cat), z = zonesOf(state), prop = lane === "proposed";
    var on = {};
    if (prop) selectedComps(state, cat).forEach(function (x) { on[x.c.id] = x; });
    var tools = [];
    (state.customer.tools || []).forEach(function (t, i) { if (!(prop && t.retired)) tools.push({ t: t, i: i }); });
    function tool(c) { return tools.filter(function (o) { return o.t.category === c; })[0]; }
    var net = state.customer.network || [], servers = state.customer.servers || [];
    // Same filter and index as blockModel, so ids match the diagram nodes.
    var perim = net.filter(function (n) { return n.zone === "perimeter" && n.type !== "switch"; }).map(function (n, i) { return { n: n, id: "net-p" + i }; });
    var lanSw = net.filter(function (n) { return n.zone === "internal" && n.type === "switch"; })[0];
    var cloudGw = net.filter(function (n) { return n.zone === "cloud"; })[0];
    // Prefer an application server as the example destination (not a DC or hypervisor host).
    var infra = /directory|domain controller|hyper-v|esx|virtuali[sz]ation|hypervisor/i;
    function apps(zone) { var all = servers.filter(function (s) { return s.zone === zone; }); var a = all.filter(function (s) { return !infra.test(s.role || ""); }); return a.length ? a : all; }
    var dcSrv = apps("internal"), cloudSrv = apps("cloud");
    var hasDc = z.internal && dcSrv.length > 0, hasCloudApp = cloudSrv.length > 0;
    var vpn = tool("vpn"), curInspect = tool("ngfw") || tool("swg");
    var ngfw = prop ? (on["pan-pa"] || on["pan-vm"] || on["fp-ngfw-appl"]) : null;
    var remotePop = prop ? (on["pa-mu"] || on["dsc-swg"]) : null;
    var sePop = prop && on["dsc-agent"] && on["dsc-swg"] && P.smartEdgeMode === "all" ? on["dsc-swg"] : null;
    var ztna = prop && on["pa-ztna-conn"] && on["pa-mu"] ? { svc: on["pa-mu"], conn: on["pa-ztna-conn"] }
      : prop && on["dsc-connector"] && on["dsc-ztna"] ? { svc: on["dsc-ztna"], conn: on["dsc-connector"] } : null;
    var ztnaZone = null;
    if (ztna) {
      var host = (state.proposed.placement || {})[ztna.conn.c.id], hs = servers.filter(function (s) { return s.name === host; })[0];
      ztnaZone = hs ? hs.zone : effZone(z, ztna.conn.c.zone);
      if (ztnaZone === "dmz") ztnaZone = "internal";
    }

    function insp(cid) {
      var f = prop && P.decryptProposed && NET.inspection[cid];
      return f ? { by: on[cid].c.name, status: f.status, sources: f.sources, note: f.text } : null;
    }
    // HQ edge, listed from the inside out.
    function edge() {
      var list = [], fws = perim.filter(function (d) { return d.n.type === "firewall"; }), rest = perim.filter(function (d) { return d.n.type !== "firewall"; });
      if (ngfw) {
        list.push({ id: "comp-" + ngfw.c.id, label: ngfw.c.name, site: "hq", zone: "perimeter", kind: "device", inspect: insp(ngfw.c.id),
          note: fws.length ? "Assumed to replace the current perimeter firewall (" + fws.map(function (d) { return d.n.name; }).join(", ") + ")." : "" });
      } else {
        var ci = curInspect && P.decryptCurrent ? { by: curInspect.t.name, status: "ASSUMED", sources: [], note: "Assumed: the current " + cat.genericControls[curInspect.t.category].label + " decrypts TLS." } : null;
        if (fws.length) fws.forEach(function (d, k) { list.push({ id: d.id, label: d.n.name, site: "hq", zone: "perimeter", kind: "device", inspect: k === 0 ? ci : null }); });
        else if (ci) list.push({ id: "tool-" + curInspect.i, label: curInspect.t.name, site: "hq", zone: "perimeter", kind: "device", inspect: ci });
      }
      rest.forEach(function (d) { list.push({ id: d.id, label: d.n.name, site: "hq", zone: "perimeter", kind: "device" }); });
      return list;
    }
    function hqIn(rtt) { // from outside to inside; the innermost device terminates the tunnel
      var e = edge().reverse();
      if (!e.length) e = [{ id: vpn ? "tool-" + vpn.i : "hq-edge", label: "HQ gateway", site: "hq", zone: "perimeter", kind: "device" }];
      e[0].rtt = rtt;
      e[e.length - 1].turn = true;
      return e;
    }
    function outAfterTurn() { return edge().slice(1); }
    var officeU = { id: "endpoints", label: "Office user", site: "hq", zone: "endpoint", kind: "user" };
    var remoteU = { id: "remote-users", label: "Remote user", site: "remote", zone: "internet", kind: "user" };
    function lan() { return { id: lanSw ? "net-" + lanSw.name : "hq-lan", label: lanSw ? lanSw.name : "HQ LAN", site: "hq", zone: "internal", kind: "device", rtt: P.lan }; }
    function inet(rtt, label) { return { id: "internet", label: label || "Internet transit", site: "internet", zone: "internet", kind: "transit", rtt: rtt, note: "Counted as one hop; the ISP routers inside it are not modelled." }; }
    function saas(rtt) { return { id: "internet", label: "SaaS / website", site: "saas", zone: "internet", kind: "dest", rtt: rtt || 0 }; }
    function dcApp(rtt) { return { id: "servers-internal", label: "Datacentre app (" + dcSrv[0].name + ")", site: "hq", zone: "internal", kind: "dest", rtt: rtt || 0 }; }
    function cloudApp(rtt) { return { id: "servers-cloud", label: "Cloud app (" + cloudSrv[0].name + ")", site: "cloud", zone: "cloud", kind: "dest", rtt: rtt || 0 }; }
    function toCloud(rtt) { // cloud gateway (if entered) then the app
      return cloudGw ? [{ id: "net-" + cloudGw.name, label: cloudGw.name, site: "cloud", zone: "cloud", kind: "device", rtt: rtt }, cloudApp(0)] : [cloudApp(rtt)];
    }
    function pop(x, rtt) { return { id: "comp-" + x.c.id, label: x.c.name, site: "pop", zone: "cloud", kind: "pop", rtt: rtt, inspect: insp(x.c.id) }; }
    function zsvc(rtt) { return { id: "comp-" + ztna.svc.c.id, label: ztna.svc.c.name + " (private-app access)", site: "pop", zone: "cloud", kind: "pop", rtt: rtt }; }
    function conn(rtt) { return { id: "comp-" + ztna.conn.c.id, label: ztna.conn.c.name, site: ztnaZone === "cloud" ? "cloud" : "hq", zone: ztnaZone, kind: "device", rtt: rtt }; }

    var flows = [];
    function add(id, label, path, extra) { flows.push(Object.assign({ id: id, label: label, path: (path || []).filter(Boolean), notes: [] }, extra || {})); }
    function turnOf(path) { return path.filter(function (n) { return n.turn; })[0]; }

    if (z.internal) {
      if (sePop) add("office-saas", "Office user → SaaS / Internet", [officeU, lan()].concat(edge(), [inet(P.hqToPop, "Internet to cloud PoP"), pop(sePop, 0), saas(P.popToInternet)]),
        { notes: ["SmartEdge in 'all HTTP traffic' mode sends office web traffic to the cloud proxy."] });
      else add("office-saas", "Office user → SaaS / Internet", [officeU, lan()].concat(edge(), [inet(P.hqToInternet), saas(0)]),
        { notes: prop && on["pa-mu"] && P.gpInternalDetection ? ["Internal host detection: office users do not tunnel to Prisma Access."] : [] });
      if (hasDc) {
        if (sePop && !P.smartEdgeExcludePrivate) {
          var back = ztna && ztnaZone === "internal" ? [conn(P.popToHq), dcApp(P.lan)] : [dcApp(P.popToHq)];
          add("office-dc", "Office user → datacentre app", [officeU, lan()].concat(edge(), [inet(P.hqToPop, "Internet to cloud PoP"), pop(sePop, 0)], back),
            { hairpin: { at: "comp-" + sePop.c.id, label: sePop.c.name, fact: "smartedge-private", reason: "Office traffic to an internal web app leaves HQ, is proxied in the cloud and comes back. Exclude private networks in SmartEdge to keep it local." },
              notes: ztna && ztnaZone === "internal" ? [] : ["Without a ZTNA connector in the datacentre, the cloud proxy may be unable to reach private addresses at all."] });
        } else add("office-dc", "Office user → datacentre app", [officeU, lan(), dcApp(0)]);
      }
      if (hasCloudApp) add("office-cloud", "Office user → cloud (IaaS) app", [officeU, lan()].concat(edge(), toCloud(P.hqToCloud)));
    }

    if (P.remoteUsers) {
      if (remotePop) add("remote-saas", "Remote user → SaaS / Internet", [remoteU, pop(remotePop, P.userToPop), saas(P.popToInternet)]);
      else if (vpn && P.vpnMode === "full" && z.internal) {
        var p1 = [remoteU, inet(P.userToHq, "Internet (VPN tunnel)")].concat(hqIn(0), outAfterTurn(), [inet(P.hqToInternet), saas(0)]), t1 = turnOf(p1);
        add("remote-saas", "Remote user → SaaS / Internet", p1, { hairpin: { at: t1.id, label: t1.label, fact: "hairpin", reason: "Full-tunnel VPN: Internet-bound traffic is carried to HQ and sent back out to the Internet." } });
      } else add("remote-saas", "Remote user → SaaS / Internet", [remoteU, inet(P.userToInternet, "Local Internet breakout"), saas(0)],
        { notes: [vpn ? "Split tunnel: Internet traffic does not enter the VPN." : "No VPN or cloud security service for remote users."] });

      if (hasDc) {
        if (ztna && ztnaZone === "internal") add("remote-dc", "Remote user → datacentre app", [remoteU, zsvc(P.userToPop), conn(P.popToHq), dcApp(P.lan)]);
        else if (prop && on["pa-mu"] && on["pa-sc"]) {
          var e1 = edge().reverse(); e1[0] && (e1[0].rtt = P.popToHq);
          add("remote-dc", "Remote user → datacentre app", [remoteU, pop(on["pa-mu"], P.userToPop), { id: "comp-pa-sc", label: on["pa-sc"].c.name, site: "pop", zone: "cloud", kind: "device", rtt: 0 }].concat(e1, [lan(), dcApp(0)]));
        } else if (vpn) add("remote-dc", "Remote user → datacentre app", [remoteU, inet(P.userToHq, "Internet (VPN tunnel)")].concat(hqIn(0), [lan(), dcApp(0)]));
        else add("remote-dc", "Remote user → datacentre app", [], { unreachable: "No remote-access path (no VPN or ZTNA) in this lane." });
      }

      if (hasCloudApp) {
        if (ztna && ztnaZone === "cloud") add("remote-cloud", "Remote user → cloud (IaaS) app", [remoteU, zsvc(P.userToPop), conn(P.popToCloud), cloudApp(P.lan)]);
        else if (prop && on["pa-mu"] && on["pa-sc"] && z.internal) {
          var e2 = edge().reverse(); e2[0].rtt = P.popToHq; e2[e2.length - 1].turn = true;
          var p2 = [remoteU, pop(on["pa-mu"], P.userToPop), { id: "comp-pa-sc", label: on["pa-sc"].c.name, site: "pop", zone: "cloud", kind: "device", rtt: 0 }].concat(e2, outAfterTurn(), toCloud(P.hqToCloud)), t2 = turnOf(p2);
          add("remote-cloud", "Remote user → cloud (IaaS) app", p2, { hairpin: { at: t2.id, label: t2.label, fact: "hairpin", reason: "Cloud-app traffic goes through the service connection to HQ and then on to the cloud. A ZTNA connector in the cloud would avoid this." } });
        } else if (vpn && z.internal) {
          var p3 = [remoteU, inet(P.userToHq, "Internet (VPN tunnel)")].concat(hqIn(0), outAfterTurn(), toCloud(P.hqToCloud)), t3 = turnOf(p3);
          add("remote-cloud", "Remote user → cloud (IaaS) app", p3, { hairpin: { at: t3.id, label: t3.label, fact: "hairpin", reason: "VPN traffic for the cloud app is backhauled through HQ, then sent on to the cloud." } });
        } else add("remote-cloud", "Remote user → cloud (IaaS) app", [remoteU, inet(P.userToInternet)].concat(toCloud(0)),
          { notes: ["Reached directly over the Internet: the app must be Internet-exposed or use the cloud provider's own remote access (not modelled)."] });
      }
    }

    // Metrics. Hops = network/security elements between source and destination.
    flows.forEach(function (f) {
      if (!f.path.length) { f.hops = f.latency = f.inspections = null; return; }
      var lat = 0;
      f.path.forEach(function (n, i) {
        lat += Number(n.rtt) || 0;
        if (i > 0 && i < f.path.length - 1) lat += n.inspect ? P.inspectMs : n.kind === "transit" ? 0 : P.deviceMs;
      });
      f.hops = f.path.length - 2;
      f.latency = Math.round(lat * 10) / 10;
      f.inspections = f.path.filter(function (n) { return n.inspect; }).length;
      if (!f.hairpin) { // safety net: a site that is left and later re-entered
        var seen = [], last = null;
        f.path.forEach(function (n, i) {
          if (["internet", "saas", "remote"].indexOf(n.site) >= 0 || n.site === last) { last = n.site; return; }
          if (seen.indexOf(n.site) >= 0 && !f.hairpin) f.hairpin = { at: f.path[i - 1].id, label: f.path[i - 1].label, fact: "hairpin", reason: "Traffic leaves " + n.site + " and comes back to it." };
          seen.push(n.site); last = n.site;
        });
      }
    });

    // Inspection points (unique), and where they sit.
    var points = [];
    flows.forEach(function (f) { f.path.forEach(function (n) { if (n.inspect && !points.some(function (p) { return p.id === n.id; })) points.push({ id: n.id, label: n.label, inspect: n.inspect }); }); });
    function pointsIn(fid) { var f = flows.filter(function (x) { return x.id === fid; })[0]; return f ? f.path.filter(function (n) { return n.inspect; }).map(function (n) { return n.label; }) : []; }

    // What bypasses what.
    var B = [];
    function by(id, what, bypasses) { var f = NET.bypass[id]; B.push({ id: id, what: what, bypasses: bypasses, text: f.text, status: f.status, sources: f.sources || [], note: f.note }); }
    var edgeLabels = edge().map(function (n) { return n.label; }).join(", ") || "HQ perimeter";
    var labels = points.map(function (p) { return p.label; }).join(", ");
    if (P.remoteUsers && !remotePop && vpn && P.vpnMode === "split") by("split-tunnel", "Remote users' Internet / SaaS traffic", edgeLabels);
    if (P.remoteUsers && !remotePop && !vpn) by("no-remote-control", "Remote users' Internet / SaaS traffic", "All network security controls");
    if (points.length) { by("decrypt-exclusions", "Pinned-certificate apps and excluded sites", "Content inspection at " + labels); by("m365", "Microsoft 365 traffic (if bypassed per Microsoft)", "TLS inspection at " + labels); }
    if (prop && on["pa-mu"] && z.internal && P.gpInternalDetection) by("gp-internal", "Office users' traffic", on["pa-mu"].c.name);
    if (ztna) by("ztna-perimeter", "Remote private-app sessions", edgeLabels + " (inbound path)");
    if (prop && on["dsc-agent"]) by("smartedge-bypass", "Sites/networks on SmartEdge bypass lists" + (P.smartEdgeMode === "managed" ? " and all non-managed web traffic" : ""), (on["dsc-swg"] ? on["dsc-swg"].c.name : "Cloud proxy"));
    if (sePop && hasDc && !P.smartEdgeExcludePrivate) by("smartedge-private", "Office traffic to internal web apps", "The local path (it is hairpinned through the cloud)");
    var epc = tools.some(function (o) { return o.t.category === "edr" || o.t.category === "antivirus"; }) || on["dlp-endpoint"] || on["cs-sensor"] || on["xdr-agent"];
    if (epc) by("endpoint-controls", "Network bypasses (split tunnel, decryption exclusions)", "Nothing on the device: endpoint controls still apply");
    if (prop && (on["dsc-agent"] || on["pa-gp"] || on["cs-sensor"] || on["xdr-agent"] || on["dlp-endpoint"])) by("unmanaged", "Unmanaged / BYOD devices", "Agent-based controls");

    // Certificate pinning: enforced by the client; exclusions are needed at inspection points on its path.
    var pinning = NET.tlsSensitive.filter(function (e) { return e.generic || on[e.component]; }).map(function (e) {
      return { entry: e, office: pointsIn("office-saas"), remote: pointsIn("remote-saas") };
    });
    return { lane: lane, params: P, flows: flows, points: points, bypasses: B, pinning: pinning };
  }

  var api = { index: index, defaultComponents: defaultComponents, selectedComps: selectedComps, laneControls: laneControls,
    evaluate: evaluate, compare: compare, hardwareCheck: hardwareCheck, blockModel: blockModel, deployModel: deployModel,
    netParams: netParams, trafficAnalysis: trafficAnalysis, logicalModel: logicalModel };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SecSimModel = api;
})(this);
