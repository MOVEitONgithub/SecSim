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

  function blockModel(state, cat, lane) {
    var z = zonesOf(state), servers = state.customer.servers || [], net = state.customer.network || [];
    var prop = lane === "proposed";
    function srv(zone, label) {
      var list = servers.filter(function (s) { return s.zone === zone; });
      return list.length ? [{ id: "servers-" + zone, label: label, sub: list.map(function (s) { return s.name; }).join(", "), kind: "srv" }] : [];
    }
    var cols = [
      { key: "internet", label: "Internet", items: [{ id: "internet", label: "Internet", sub: "Senders, websites, attackers", kind: "zone" }] },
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

  function deployModel(state, cat, lane) {
    var z = zonesOf(state), servers = state.customer.servers || [], net = state.customer.network || [];
    var prop = lane === "proposed", sel = prop ? selectedComps(state, cat) : [];
    var placement = state.proposed.placement || {};
    function chip(x) { return { id: "comp-" + x.c.id, label: x.c.name, kind: "prod", status: x.c.hw ? x.c.hw.status : x.c.role.status }; }
    function hostItems(zone) {
      var items = net.filter(function (n) { return n.zone === zone; }).map(function (n) { return { id: "net-" + n.name, label: n.name, sub: n.type, kind: "net", chips: [] }; });
      servers.filter(function (s) { return s.zone === zone; }).forEach(function (s) {
        items.push({ id: "srv-" + s.name, label: s.name, sub: [s.role, s.cpu + "c / " + s.ramGB + " GB / " + s.diskGB + " GB", s.os].filter(Boolean).join(" · "), kind: "host",
          chips: sel.filter(function (x) { return x.c.placement === "onprem" && placement[x.c.id] === s.name; }).map(chip) });
      });
      sel.filter(function (x) { return x.c.placement === "onprem" && placement[x.c.id] === "__new__" && effZone(z, x.c.zone === "perimeter" ? "internal" : x.c.zone) === zone; }).forEach(function (x) {
        items.push({ id: "new-" + x.c.id, label: "New host (to provision)", sub: x.c.hw && x.c.hw.min ? "needs " + [x.c.hw.min.cpu + "c", x.c.hw.min.ramGB + " GB", x.c.hw.min.diskGB + " GB"].join(" / ") + " min" : "size unverified", kind: "newhost", chips: [chip(x)] });
      });
      return items;
    }
    function toolsChip(zone) {
      return toolItems(state, cat, zone, lane).map(function (t) { return { id: t.id, label: t.label, kind: "tool" }; });
    }
    var perim = net.filter(function (n) { return n.zone === "perimeter" && n.type !== "switch"; }).map(function (n, i) { return { id: "net-p" + i, label: n.name, sub: n.type, kind: "net", chips: [] }; });
    perim = perim.concat(net.filter(function (n) { return n.zone === "perimeter" && n.type === "switch"; }).map(function (n) {
      return { id: "net-" + n.name, label: n.name, sub: n.type, kind: "net", chips: [] };
    }));
    var pt = toolsChip("perimeter");
    if (pt.length) perim.push({ id: "tools-perimeter", label: "Current perimeter tools", sub: "where they run is not modelled", kind: "toolbox", chips: pt });
    sel.filter(function (x) { return x.c.placement === "appliance"; }).forEach(function (x) {
      perim.push({ id: "appl-" + x.c.id, label: "Vendor appliance", sub: x.p.name, kind: "appliance", chips: [chip(x)] });
    });
    var unplaced = sel.filter(function (x) { return x.c.placement === "onprem" && !placement[x.c.id]; });
    if (unplaced.length) perim.push({ id: "unplaced", label: "Not yet placed", sub: "assign a host in Hardware check", kind: "unplaced", chips: unplaced.map(chip) });

    var cols = [{ key: "internet", label: "Internet", items: [{ id: "internet", label: "Internet", sub: "ISP uplink", kind: "zone", chips: [] }] },
      { key: "perimeter", label: "Perimeter", items: perim }];
    if (z.dmz) cols.push({ key: "dmz", label: "DMZ", items: hostItems("dmz") });
    var it = toolsChip("internal");
    if (z.internal) {
      var internal = hostItems("internal");
      if (it.length) internal.push({ id: "tools-internal", label: "Current internal tools", sub: "", kind: "toolbox", chips: it });
      cols.push({ key: "internal", label: "Internal", items: internal });
    }
    cols.push({ key: "endpoint", label: "Endpoints", items: [{ id: "endpoints", label: "Endpoints", sub: "agents installed per device", kind: "host",
      chips: toolsChip("endpoint").concat(sel.filter(function (x) { return x.c.placement === "endpoint"; }).map(chip)) }] });
    var cloudItems = hostItems("cloud");
    var cchips = toolsChip("cloud").concat(z.internal ? [] : it, sel.filter(function (x) { return x.c.placement === "cloud"; }).map(chip));
    if (cchips.length) cloudItems.push({ id: "cloud-services", label: "SaaS / vendor cloud services", sub: "tenants, no customer hardware", kind: "toolbox", chips: cchips });
    return { cols: cols, cloud: (z.cloud || cloudItems.length) ? { key: "cloud", label: "Cloud", items: cloudItems } : null, flow: true, deploy: true };
  }

  var api = { index: index, defaultComponents: defaultComponents, selectedComps: selectedComps, laneControls: laneControls,
    evaluate: evaluate, compare: compare, hardwareCheck: hardwareCheck, blockModel: blockModel, deployModel: deployModel };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SecSimModel = api;
})(this);
