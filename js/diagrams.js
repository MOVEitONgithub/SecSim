// SecSim diagrams: renders a column/zone model (from SecSimModel.blockModel / deployModel)
// as an inline SVG, and exposes helpers to animate an attack token across it.
(function (root) {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var W = 1000, PAD = 12, GAP = 14, INET_W = 112;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function trunc(s, w, px) { s = String(s || ""); var n = Math.max(4, Math.floor((w - 16) / (px * 0.56))); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

  function itemH(it) { return it.sub ? 40 : 28; }


  var topologyIcons = {
    internet: '<path d="M9 25h18a6 6 0 0 0 0-12 9 9 0 0 0-17-2 7 7 0 0 0-1 14Z"/>',
    cloud: '<path d="M9 22h18a6 6 0 0 0 0-12 9 9 0 0 0-17-2 7 7 0 0 0-1 14Z"/><path d="M18 22v8m-7 0h14"/>',
    server: '<rect x="8" y="3" width="20" height="30" rx="3"/><path d="M8 13h20M8 23h20M13 8h3m-3 10h3m-3 10h3"/>',
    endpoint: '<rect x="3" y="5" width="30" height="21" rx="3"/><path d="M18 26v5m-8 0h16"/>',
    router: '<ellipse cx="18" cy="9" rx="14" ry="5"/><path d="M4 9v16c0 7 28 7 28 0V9M4 19c0 7 28 7 28 0m-19-2h9m-3-3 3 3-3 3"/>',
    switch: '<rect x="2" y="9" width="32" height="18" rx="4"/><path d="M7 15h4m3 0h4m3 0h4m3 0h1M7 21h4m3 0h4m3 0h4m3 0h1"/>',
    firewall: '<rect x="3" y="6" width="30" height="24" rx="3"/><path d="M3 14h30M3 22h30M13 6v8m10 0v8m-10 0v8"/>',
    toolbox: '<rect x="4" y="10" width="28" height="21" rx="4"/><path d="M12 10V7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3M4 19h28m-14-2v5"/>'
  };

  function topologyIcon(item) {
    if (item.id === "internet") return "internet";
    if (item.id === "endpoints" || item.id === "remote-users") return "endpoint";
    if (item.id === "cloud-services") return "cloud";
    if (item.kind === "host" || item.kind === "newhost") return "server";
    if (item.kind === "appliance") return "firewall";
    if (item.kind === "net" && Object.prototype.hasOwnProperty.call(topologyIcons, item.sub)) return item.sub;
    return "toolbox";
  }

  // ---------- Deployment: physical topology with explicit device-to-device links ----------
  function renderGraph(container, model, opts) {
    var Wd = 1000, CX = 530, y = 12;
    var bg = [], links = [], nodes = [], details = [], pos = Object.create(null), place = {};
    var items = model.items, byId = {};
    items.forEach(function (it) { byId[it.id] = it; });
    function isNet(it) { return it.kind === "net" || it.kind === "appliance" || it.id === "internet"; }
    function shown(it) { var n = (it.chips || []).length; return Math.min(n, 4) + (n > 4 ? 1 : 0); }
    function hgt(it) { return 62 + shown(it) * 15; }
    model.bands.forEach(function (band) {
      var inBand = items.filter(function (it) { return it.zone === band.key; });
      var rows = [], netRow = inBand.filter(isNet), other = inBand.filter(function (it) { return !isNet(it); });
      [netRow, other].forEach(function (r) { for (var i = 0; i < r.length; i += 7) rows.push(r.slice(i, i + 7)); });
      var top = y, cy = y + 30;
      rows.forEach(function (r) {
        r = r.map(function (it, i) { return { it: it, i: i }; }).sort(function (a, b) {
          var pa = place[a.it.parent], pb = place[b.it.parent];
          return ((pa ? pa.x : 1e6) - (pb ? pb.x : 1e6)) || (a.i - b.i);
        }).map(function (o) { return o.it; });
        var slot = Math.min(180, (Wd - 120) / r.length), rh = 0;
        r.forEach(function (it, i) {
          var x = CX + (i - (r.length - 1) / 2) * slot;
          place[it.id] = { x: x, y: cy + 20, w: slot };
          rh = Math.max(rh, hgt(it));
        });
        cy += rh + 12;
      });
      var bh = Math.max(cy - top, 80);
      bg.push('<rect class="zone-bg zone-' + band.key + '" data-zone="' + band.key + '" x="12" y="' + top + '" width="' + (Wd - 24) + '" height="' + bh + '" rx="8"/>' +
        '<text class="zone-label" x="26" y="' + (top + 20) + '">' + esc(band.label) + "</text>");
      pos["zone:" + band.key] = { x: 70, y: top + 16 };
      y = top + bh + 12;
    });
    // Links (drawn under the devices).
    items.forEach(function (it) {
      var a = place[it.id], b = it.parent && place[it.parent];
      if (!a || !b) return;
      var cls = "topology-link" + (it.dashed ? " topology-dashed" : it.inferred ? " topology-inferred" : ""), d, mx, my;
      if (Math.abs(a.y - b.y) < 4) {
        var s = a.x > b.x ? 1 : -1;
        d = "M" + (b.x + s * 22) + " " + b.y + "H" + (a.x - s * 22); mx = (a.x + b.x) / 2; my = a.y - 6;
      } else {
        var down = a.y > b.y, y1 = down ? a.y - 20 : a.y + 20, y2 = down ? b.y + 20 : b.y - 20, ym = (y1 + y2) / 2;
        d = "M" + a.x + " " + y1 + "C" + a.x + " " + ym + " " + b.x + " " + ym + " " + b.x + " " + y2; mx = (a.x + b.x) / 2; my = ym;
        links.push('<circle class="topology-port" cx="' + a.x + '" cy="' + y1 + '" r="3"/><circle class="topology-port" cx="' + b.x + '" cy="' + y2 + '" r="3"/>');
      }
      links.push('<path class="' + cls + '" d="' + d + '"><title>' + esc(it.label + " ↔ " + byId[it.parent].label + (it.inferred ? " (default link: not recorded in the customer data)" : "")) + "</title></path>");
      if (it.linkLabel) links.push('<text class="link-label" x="' + mx + '" y="' + my + '">' + esc(it.linkLabel) + "</text>");
    });
    items.forEach(function (it) {
      var p = place[it.id];
      if (!p) return;
      pos[it.id] = { x: p.x, y: p.y };
      var tip = [it.label];
      if (it.sub) tip.push(it.sub);
      if (it.parent && byId[it.parent]) tip.push("Connected to: " + byId[it.parent].label + (it.inferred ? " (default; not recorded)" : ""));
      (it.chips || []).forEach(function (c) { tip.push("Runs: " + c.label + (c.status && c.status !== "VERIFIED" ? " [" + c.status + "]" : "")); });
      var di = details.push(tip) - 1, w = Math.min(p.w - 8, 172);
      var chips = (it.chips || []).slice(0, 4).map(function (c, k) {
        var cy2 = p.y + 46 + k * 15;
        pos[c.id] = { x: p.x, y: cy2 };
        return '<g class="chip k-' + (c.kind || "prod") + '" data-id="' + esc(c.id) + '"><rect x="' + (p.x - w / 2) + '" y="' + (cy2 - 6) + '" width="' + w + '" height="13" rx="4"/>' +
          '<text class="chip-line" x="' + p.x + '" y="' + (cy2 + 4) + '">' + esc(trunc(c.label, w + 10, 10)) + "</text></g>";
      }).join("");
      if ((it.chips || []).length > 4) {
        chips += '<text class="chip-more" x="' + p.x + '" y="' + (p.y + 46 + 4 * 15 + 4) + '">+' + (it.chips.length - 4) + " more</text>";
        it.chips.slice(4).forEach(function (c) { pos[c.id] = { x: p.x, y: p.y + 46 + 4 * 15 }; });
      }
      var status = (it.chips || []).some(function (c) { return c.status === "UNVERIFIED"; }) ? "UNVERIFIED" : (it.chips || []).some(function (c) { return c.status === "PARTIAL"; }) ? "PARTIAL" : "";
      nodes.push('<g class="node topology-device k-' + it.kind + '" data-id="' + esc(it.id) + '" data-detail="' + di + '" tabindex="0" role="button" aria-label="' + esc(tip.join(". ")) + '">' +
        '<rect class="topology-hit" x="' + (p.x - w / 2 - 4) + '" y="' + (p.y - 22) + '" width="' + (w + 8) + '" height="' + (hgt(it) - 4) + '" rx="8"/>' +
        '<g class="device-symbol" transform="translate(' + (p.x - 18) + " " + (p.y - 18) + ')">' + topologyIcons[topologyIcon(it)] + "</g>" +
        '<text class="device-name" x="' + p.x + '" y="' + (p.y + 32) + '">' + esc(trunc(it.label, w + 20, 12)) + "</text>" +
        (status ? '<text class="device-status s-' + status + '" x="' + (p.x + w / 2 - 2) + '" y="' + (p.y - 10) + '" text-anchor="end">' + status + "</text>" : "") + chips + "</g>");
    });
    container.innerHTML = '<div class="topology-wrap"><div class="topology-scroll"><svg class="diagram topology" xmlns="' + NS + '" viewBox="0 0 ' + Wd + " " + y +
      '" role="group" aria-label="' + esc(opts.title || "Deployment diagram") + '">' + bg.join("") + '<g aria-hidden="false">' + links.join("") + "</g>" + nodes.join("") +
      '<polyline class="trail" points=""/><g class="token" style="opacity:0"><circle r="9"/><circle r="4" class="core"/></g></svg></div><div class="device-tooltip" role="tooltip" hidden></div></div>';
    bindDeviceDetails(container, details);
    return controller(container.querySelector("svg"), pos);
  }

  // ---------- Block diagram: channel layout like a slide (zone columns, channel rows, flow arrows, gap notes) ----------
  function wrapText(s, chars) {
    var words = String(s || "").split(/\s+/), lines = [""];
    words.forEach(function (w) {
      var cur = lines[lines.length - 1];
      if ((cur + " " + w).trim().length > chars && cur) lines.push(w); else lines[lines.length - 1] = (cur + " " + w).trim();
    });
    if (lines.length > 2) { lines = lines.slice(0, 2); lines[1] = trunc(lines[1], chars * 7, 12); }
    return lines;
  }
  function renderLogical(container, m, opts) {
    var Wl = 1000, M = 12, CG = 14, SG = 12, PADC = 14, BH = 54;
    var prop = m.lane === "proposed";
    var cols = m.columns.map(function (c) { return { key: c.key, label: c.label, tone: c.tone || c.key, slots: 1 }; });
    var ci = {}; cols.forEach(function (c, i) { ci[c.key] = i; });
    m.blocks.forEach(function (b) { var c = cols[ci[b.col]]; if (c) c.slots = Math.max(c.slots, (b.slot || 0) + 1); });
    var totalSlots = cols.reduce(function (s, c) { return s + c.slots; }, 0);
    var fixed = cols.reduce(function (s, c) { return s + 2 * PADC + SG * (c.slots - 1); }, 0);
    var slotW = (Wl - 2 * M - CG * (cols.length - 1) - fixed) / totalSlots, x = M;
    cols.forEach(function (c) { c.x = x; c.w = c.slots * slotW + SG * (c.slots - 1) + 2 * PADC; x += c.w + CG; });
    var title = prop ? "Proposed architecture: which assumed gaps the selected products close" : (m.title || "Current architecture");
    var top = M + 34, headerH = 32;
    function extra(b) { return (b.gap ? 1 : 0) + (prop && b.gap ? b.chips.length : 0) + (b.retired ? 1 : 0); }
    var nRows = Math.max(m.rows.length, m.blocks.reduce(function (s, b) { return Math.max(s, (b.row || 0) + 1); }, 0));
    var rowY = [], y = top + headerH + 10;
    for (var r = 0; r < nRows; r++) {
      rowY[r] = y;
      var hmax = BH;
      m.blocks.forEach(function (b) { if ((b.row || 0) === r) hmax = Math.max(hmax, BH + 8 + extra(b) * 16); });
      y += hmax + 34;
    }
    var sup = {}, supMax = 0;
    (m.support || []).forEach(function (s) { (sup[s.col] = sup[s.col] || []).push(s); supMax = Math.max(supMax, sup[s.col].length); });
    var supTop = y;
    if (supMax) y += 22 + supMax * 30;
    var bandBottom = y, H = bandBottom + (m.caption ? 30 : 12);
    var parts = [], pos = Object.create(null), aliases = Object.create(null), place = {};
    parts.push('<text class="l-title" x="' + (Wl / 2) + '" y="' + (M + 20) + '">' + esc(title) + "</text>");
    cols.forEach(function (c) {
      parts.push('<rect class="zone-bg lz-' + esc(c.tone) + '" data-zone="' + esc(c.key) + '" x="' + c.x + '" y="' + top + '" width="' + c.w + '" height="' + (bandBottom - top) + '" rx="4"/>' +
        '<text class="l-col" x="' + (c.x + 12) + '" y="' + (top + 21) + '">' + esc(c.label) + "</text>");
      pos["zone:" + c.key] = { x: c.x + c.w / 2, y: top + 16 };
    });
    Object.keys(m.zoneMap || {}).forEach(function (phys) {
      var c = cols[ci[m.zoneMap[phys]]];
      if (c) { pos["zone:" + phys] = { x: c.x + c.w / 2, y: top + 16 }; aliases["zone:" + phys] = c.key; }
    });
    // Blocks
    m.blocks.forEach(function (b) {
      var c = cols[ci[b.col]];
      if (!c) return;
      var bx = c.x + PADC + (b.slot || 0) * (slotW + SG), by = rowY[b.row || 0];
      place[b.id] = { x: bx, y: by, w: slotW, h: BH, col: ci[b.col], slot: b.slot || 0 };
      pos[b.id] = { x: bx + slotW / 2, y: by + BH / 2 };
      (b.refs || []).forEach(function (ref) { if (!pos[ref]) { pos[ref] = pos[b.id]; aliases[ref] = b.id; } });
      var lines = wrapText(b.label, Math.floor(slotW / 7.4)), s = "";
      var tip = b.label + (b.gap ? " | Assumed gap: " + b.gap.text : "") + (b.gap && b.gap.advice ? " | " + b.gap.advice : "");
      s += '<g class="node lblock' + (b.retired ? " retired" : "") + (b.gap ? (prop ? (b.gapState === "addressed" ? " gap-closed" : " gap-open") : " gap-open") : "") + '" data-id="' + esc(b.id) + '"><title>' + esc(tip) + "</title>" +
        '<rect x="' + bx + '" y="' + by + '" width="' + slotW + '" height="' + BH + '" rx="7"/>';
      lines.forEach(function (ln, k) { s += '<text class="l-label" x="' + (bx + slotW / 2) + '" y="' + (by + BH / 2 + 5 + (k - (lines.length - 1) / 2) * 16) + '">' + esc(ln) + "</text>"; });
      var ty = by + BH + 16;
      if (b.retired) { s += '<text class="l-gap l-retired" x="' + (bx + slotW / 2) + '" y="' + ty + '">Retired in the proposal</text>'; ty += 16; }
      if (b.gap) {
        var txt = !prop ? b.gap.text : b.gapState === "addressed" ? "✓ Closed: " + b.gap.text : "✗ Still open: " + b.gap.text;
        s += '<text class="l-gap' + (prop && b.gapState === "addressed" ? " ok" : "") + '" x="' + (bx + slotW / 2) + '" y="' + ty + '">' + esc(trunc(txt, slotW + 60, 11.5)) + "</text>";
        ty += 8;
        if (prop) (b.chips || []).forEach(function (f) {
          var lab = f.label + (f.status && f.status !== "VERIFIED" ? " · " + f.status : "");
          pos[f.id] = pos[f.id] || { x: bx + slotW / 2, y: ty + 6 };
          s += '<g class="chip k-prod" data-id="' + esc(f.id) + '"><title>' + esc(f.label + " (" + (f.product || "") + "): " + (f.note || "") + " [" + f.status + "]") + "</title>" +
            '<rect x="' + (bx + 4) + '" y="' + ty + '" width="' + (slotW - 8) + '" height="13" rx="4"/><text class="chip-line" x="' + (bx + slotW / 2) + '" y="' + (ty + 10) + '">' + esc(trunc(lab, slotW, 10)) + "</text></g>";
          ty += 16;
        });
      }
      parts.push(s + "</g>");
    });
    // Flow arrows between the connected blocks.
    var arrows = [];
    (m.links || []).forEach(function (l) {
      var a = place[l[0]], b = place[l[1]];
      if (!a || !b) return;
      var x1, y1, x2, y2;
      var fwd = b.col > a.col || (b.col === a.col && b.slot > a.slot), back = b.col < a.col || (b.col === a.col && b.slot < a.slot);
      if (fwd) { x1 = a.x + a.w; y1 = a.y + a.h / 2; x2 = b.x; y2 = b.y + b.h / 2; }
      else if (back) { x1 = a.x; y1 = a.y + a.h / 2; x2 = b.x + b.w; y2 = b.y + b.h / 2; }
      else { x1 = a.x + a.w / 2; x2 = b.x + b.w / 2; y1 = b.y > a.y ? a.y + a.h : a.y; y2 = b.y > a.y ? b.y : b.y + b.h; }
      arrows.push('<line class="l-flow" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" marker-end="url(#larr-' + opts.uid + ')"/>');
    });
    // Proposed supporting components (not tied to a specific gap).
    if (supMax) {
      parts.push('<text class="l-sup" x="' + (M + 6) + '" y="' + (supTop + 12) + '">Proposed supporting components</text>');
      cols.forEach(function (c) {
        (sup[c.key] || []).forEach(function (s, k) {
          var sx = c.x + PADC, sy = supTop + 20 + k * 30, sw = c.w - 2 * PADC;
          pos[s.id] = { x: sx + sw / 2, y: sy + 11 };
          parts.push('<g class="node lsup" data-id="' + esc(s.id) + '"><title>' + esc(s.label + " (" + s.product + ")") + '</title><rect x="' + sx + '" y="' + sy + '" width="' + sw + '" height="22" rx="5"/>' +
            '<text class="chip-line" x="' + (sx + sw / 2) + '" y="' + (sy + 15) + '">' + esc(trunc(s.label, sw + 10, 10.5)) + "</text></g>");
        });
      });
    }
    if (m.caption) parts.push('<text class="l-caption" x="' + (M + 6) + '" y="' + (bandBottom + 20) + '">' + esc(m.caption) + "</text>");
    var notes = m.blocks.filter(function (b) { return b.gap && b.gap.advice && (!prop || b.gapState !== "addressed"); }).map(function (b) {
      return "<li><b>" + esc(b.label) + ":</b> " + esc(b.gap.advice) + (opts.srcLinks ? " " + opts.srcLinks(b.gap.adviceSources || []) : "") + "</li>";
    }).join("");
    container.innerHTML = '<svg xmlns="' + NS + '" viewBox="0 0 ' + Wl + " " + H + '" class="diagram logical" role="img" aria-label="' + esc(title) + '">' +
      '<defs><marker id="larr-' + opts.uid + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="l-arrowhead"/></marker></defs>' +
      parts.slice(0, 1 + cols.length).join("") + arrows.join("") + parts.slice(1 + cols.length).join("") +
      '<polyline class="trail" points=""/><g class="token" style="opacity:0"><circle r="9"/><circle r="4" class="core"/></g></svg>' +
      (notes ? '<ul class="l-notes">' + notes + "</ul>" : "");
    return controller(container.querySelector("svg"), pos, aliases);
  }

  function bindDeviceDetails(container, details) {
    var wrap = container.querySelector(".topology-wrap"), scroll = wrap.querySelector(".topology-scroll");
    var tip = wrap.querySelector(".device-tooltip"), active;
    function hide() { tip.hidden = true; active = null; }
    function show(device) {
      active = device;
      tip.replaceChildren();
      details[Number(device.dataset.detail)].forEach(function (line, index) {
        var el = document.createElement(index ? "div" : "strong");
        el.textContent = line;
        tip.appendChild(el);
      });
      tip.hidden = false;
      var icon = device.querySelector(".device-symbol").getBoundingClientRect();
      var area = wrap.getBoundingClientRect();
      var left = icon.left + icon.width / 2 - area.left - tip.offsetWidth / 2;
      tip.style.left = Math.max(0, Math.min(left, area.width - tip.offsetWidth)) + "px";
      tip.style.top = (icon.top - area.top + icon.height + 5) + "px";
    }
    wrap.querySelectorAll(".topology-device").forEach(function (device) {
      device.addEventListener("pointerenter", function (event) { if (event.pointerType === "mouse") show(device); });
      device.addEventListener("pointerleave", function () { if (active === device && document.activeElement !== device) hide(); });
      device.addEventListener("focus", function () { show(device); });
      device.addEventListener("blur", function () { if (active === device) hide(); });
      device.addEventListener("click", function () { show(device); });
      device.addEventListener("keydown", function (event) {
        if (event.key === "Escape") hide();
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); show(device); }
      });
    });
    scroll.addEventListener("scroll", hide);
    wrap.addEventListener("click", function (event) { if (!event.target.closest(".topology-device")) hide(); });
  }

  function render(container, model, opts) {
    opts = opts || {};
    if (model.logical) return renderLogical(container, model, opts);
    if (model.deploy) return renderGraph(container, model, opts);
    var cols = model.cols, n = cols.length;
    var colW = (W - PAD * 2 - INET_W - GAP * (n - 1)) / (n - 1);
    var x = PAD;
    cols.forEach(function (c, i) { c._x = x; c._w = i === 0 ? INET_W : colW; x += c._w + GAP; });

    var parts = [], pos = {};
    var y = PAD, cloudBottom = PAD;
    // Cloud band across the non-Internet columns.
    if (model.cloud) {
      var cx0 = cols[1]._x, cx1 = W - PAD, iw = 208, ig = 10;
      var perRow = Math.max(1, Math.floor((cx1 - cx0 - 16 + ig) / (iw + ig)));
      var rows = [], cur = [];
      model.cloud.items.forEach(function (it) { cur.push(it); if (cur.length === perRow) { rows.push(cur); cur = []; } });
      if (cur.length) rows.push(cur);
      var cy = y + 26, inner = [];
      rows.forEach(function (row) {
        var rh = Math.max.apply(null, row.map(function (it) { return itemH(it); }));
        row.forEach(function (it, k) { inner.push(nodeSvg(it, cx0 + 8 + k * (iw + ig), cy, iw, itemH(it), "cloud", pos)); });
        cy += rh + 8;
      });
      if (!rows.length) cy += 26;
      cloudBottom = cy + 4;
      parts.push('<rect class="zone-bg zone-cloud" data-zone="cloud" x="' + cx0 + '" y="' + y + '" width="' + (cx1 - cx0) + '" height="' + (cloudBottom - y) + '" rx="12"/>');
      parts.push('<text class="zone-label" x="' + (cx0 + 12) + '" y="' + (y + 17) + '">' + esc(model.cloud.label) + '</text>');
      if (!rows.length) parts.push('<text class="empty" x="' + (cx0 + 12) + '" y="' + (y + 40) + '">No cloud components</text>');
      parts = parts.concat(inner);
      pos["zone:cloud"] = { x: cx0 + (cx1 - cx0) / 2, y: y + 14 };
    }

    var top = model.cloud ? cloudBottom + 22 : PAD;
    var colH = cols.map(function (c) { return 30 + c.items.reduce(function (s, it) { return s + itemH(it) + 8; }, 0) + 4; });
    var mainH = Math.max(150, Math.max.apply(null, colH));
    cols.forEach(function (c) {
      parts.push('<rect class="zone-bg zone-' + c.key + '" data-zone="' + c.key + '" x="' + c._x + '" y="' + top + '" width="' + c._w + '" height="' + mainH + '" rx="12"/>');
      parts.push('<text class="zone-label" x="' + (c._x + 10) + '" y="' + (top + 18) + '">' + esc(c.label) + '</text>');
      pos["zone:" + c.key] = { x: c._x + c._w / 2, y: top + 14 };
      var iy = top + 28;
      if (!c.items.length) parts.push('<text class="empty" x="' + (c._x + 10) + '" y="' + (iy + 18) + '">(empty)</text>');
      c.items.forEach(function (it) { var h = itemH(it); parts.push(nodeSvg(it, c._x + 6, iy, c._w - 12, h, c.key, pos)); iy += h + 8; });
    });
    // Flow arrows between adjacent columns, plus dashed links to the cloud band.
    var ay = top + mainH / 2;
    for (var i = 0; i < n - 1; i++) {
      var a = cols[i], b = cols[i + 1];
      parts.push('<line class="flow" x1="' + (a._x + a._w - 2) + '" y1="' + ay + '" x2="' + (b._x + 2) + '" y2="' + ay + '" marker-end="url(#arr-' + opts.uid + ')"/>');
    }
    if (model.cloud) {
      var last = cols[n - 1];
      parts.push('<line class="flow dashed" x1="' + (cols[0]._x + INET_W / 2) + '" y1="' + top + '" x2="' + (cols[0]._x + INET_W / 2) + '" y2="' + (cloudBottom - 30) + '"/>');
      parts.push('<line class="flow dashed" x1="' + (cols[0]._x + INET_W / 2) + '" y1="' + (cloudBottom - 30) + '" x2="' + cols[1]._x + '" y2="' + (cloudBottom - 30) + '"/>');
      parts.push('<line class="flow dashed" x1="' + (last._x + last._w / 2) + '" y1="' + cloudBottom + '" x2="' + (last._x + last._w / 2) + '" y2="' + top + '" marker-end="url(#arr-' + opts.uid + ')"/>');
    }
    var H = top + mainH + PAD;
    var svg = '<svg xmlns="' + NS + '" viewBox="0 0 ' + W + ' ' + H + '" class="diagram" role="img" aria-label="' + esc(opts.title || "diagram") + '">' +
      '<defs><marker id="arr-' + opts.uid + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrowhead"/></marker></defs>' +
      parts.join("") + '<polyline class="trail" points=""/><g class="token" style="opacity:0"><circle r="9"/><circle r="4" class="core"/></g></svg>';
    container.innerHTML = svg;
    var el = container.querySelector("svg");
    return controller(el, pos);
  }

  function badge(status, x, y) {
    if (!status || status === "VERIFIED") return "";
    var t = status === "PARTIAL" ? "PARTIAL" : "UNVERIFIED", w = t.length * 6 + 10;
    return '<g class="sbadge s-' + t + '"><rect x="' + (x - w) + '" y="' + y + '" width="' + w + '" height="13" rx="6"/><text x="' + (x - w / 2) + '" y="' + (y + 9.5) + '" text-anchor="middle">' + t + '</text></g>';
  }

  function nodeSvg(it, x, y, w, h, zone, pos) {
    var s = '<g class="node k-' + it.kind + '" data-id="' + esc(it.id) + '" data-zone="' + zone + '"><title>' + esc(it.label + (it.sub ? " - " + it.sub : "")) + '</title>' +
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="8"/>' +
      '<text class="nl" x="' + (x + 9) + '" y="' + (y + 17) + '">' + esc(trunc(it.label, w - (it.status && it.status !== "VERIFIED" ? 70 : 0), 12.5)) + '</text>' +
      (it.sub ? '<text class="ns" x="' + (x + 9) + '" y="' + (y + 32) + '">' + esc(trunc(it.sub, w, 10.5)) + '</text>' : "") +
      badge(it.status, x + w - 4, y + 4);
    pos[it.id] = { x: x + w / 2, y: y + 16 };
    return s + "</g>";
  }

  function controller(el, pos, aliases) {
    aliases = aliases || {};
    var token = el.querySelector(".token"), trail = el.querySelector(".trail"), pts = [];
    function find(id) {
      var all = el.querySelectorAll("[data-id]");
      for (var i = 0; i < all.length; i++) if (all[i].getAttribute("data-id") === id) return all[i];
      if (aliases[id]) return find(aliases[id]);
      return null;
    }
    return {
      el: el,
      has: function (id) { return !!pos[id]; },
      where: function (id, zone) { return pos[id] || pos["zone:" + zone] || pos["zone:perimeter"] || pos.internet; },
      moveTo: function (p) {
        if (!pts.length) { token.style.transition = "none"; token.style.transform = "translate(" + p.x + "px," + p.y + "px)"; token.getBoundingClientRect(); token.style.transition = ""; }
        token.style.opacity = 1;
        token.style.transform = "translate(" + p.x + "px," + p.y + "px)";
        pts.push(p.x + "," + p.y); trail.setAttribute("points", pts.join(" "));
      },
      mark: function (id, outcome) {
        var e = find(id);
        if (!e) return;
        e.classList.add("o-" + outcome);
        if (e.classList.contains("chip")) {
          e.parentNode.classList.add("o-" + outcome);
        }
      },
      markZone: function (zone, outcome) {
        var z = el.querySelector('.zone-bg[data-zone="' + (aliases["zone:" + zone] || zone) + '"]');
        if (z) z.classList.add("o-" + outcome);
      },
      reset: function () {
        pts = []; trail.setAttribute("points", ""); token.style.opacity = 0;
        el.querySelectorAll("[class*='o-']").forEach(function (e) {
          e.getAttribute("class").split(" ").filter(function (c) { return c.indexOf("o-") === 0; }).forEach(function (c) { e.classList.remove(c); });
        });
      }
    };
  }

  root.SecSimDiagrams = { render: render };
})(this);
