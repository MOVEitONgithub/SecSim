// SecSim diagrams: renders a column/zone model (from SecSimModel.blockModel / deployModel)
// as an inline SVG, and exposes helpers to animate an attack token across it.
(function (root) {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var W = 1000, PAD = 12, GAP = 14, INET_W = 112;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function trunc(s, w, px) { s = String(s || ""); var n = Math.max(4, Math.floor((w - 16) / (px * 0.56))); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

  function itemH(it, deploy) {
    var h = it.sub ? 40 : 28;
    if (deploy && it.chips && it.chips.length) h += it.chips.length * 21 + 4;
    return h;
  }

  function render(container, model, opts) {
    opts = opts || {};
    var deploy = !!model.deploy, cols = model.cols, n = cols.length;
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
        var rh = Math.max.apply(null, row.map(function (it) { return itemH(it, deploy); }));
        row.forEach(function (it, k) { inner.push(nodeSvg(it, cx0 + 8 + k * (iw + ig), cy, iw, itemH(it, deploy), deploy, "cloud", pos)); });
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
    var colH = cols.map(function (c) { return 30 + c.items.reduce(function (s, it) { return s + itemH(it, deploy) + 8; }, 0) + 4; });
    var mainH = Math.max(150, Math.max.apply(null, colH));
    cols.forEach(function (c) {
      parts.push('<rect class="zone-bg zone-' + c.key + '" data-zone="' + c.key + '" x="' + c._x + '" y="' + top + '" width="' + c._w + '" height="' + mainH + '" rx="12"/>');
      parts.push('<text class="zone-label" x="' + (c._x + 10) + '" y="' + (top + 18) + '">' + esc(c.label) + '</text>');
      pos["zone:" + c.key] = { x: c._x + c._w / 2, y: top + 14 };
      var iy = top + 28;
      if (!c.items.length) parts.push('<text class="empty" x="' + (c._x + 10) + '" y="' + (iy + 18) + '">(empty)</text>');
      c.items.forEach(function (it) { var h = itemH(it, deploy); parts.push(nodeSvg(it, c._x + 6, iy, c._w - 12, h, deploy, c.key, pos)); iy += h + 8; });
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

  function nodeSvg(it, x, y, w, h, deploy, zone, pos) {
    var s = '<g class="node k-' + it.kind + '" data-id="' + esc(it.id) + '" data-zone="' + zone + '"><title>' + esc(it.label + (it.sub ? " - " + it.sub : "")) + '</title>' +
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="8"/>' +
      '<text class="nl" x="' + (x + 9) + '" y="' + (y + 17) + '">' + esc(trunc(it.label, w - (it.status && it.status !== "VERIFIED" ? 70 : 0), 12.5)) + '</text>' +
      (it.sub ? '<text class="ns" x="' + (x + 9) + '" y="' + (y + 32) + '">' + esc(trunc(it.sub, w, 10.5)) + '</text>' : "") +
      badge(it.status, x + w - 4, y + 4);
    pos[it.id] = { x: x + w / 2, y: y + 16 };
    if (deploy && it.chips) {
      var cy = y + (it.sub ? 40 : 28);
      it.chips.forEach(function (c) {
        s += '<g class="chip k-' + c.kind + '" data-id="' + esc(c.id) + '"><title>' + esc(c.label) + (c.status && c.status !== "VERIFIED" ? " (hardware data: " + c.status + ")" : "") + '</title>' +
          '<rect x="' + (x + 6) + '" y="' + cy + '" width="' + (w - 12) + '" height="17" rx="5"/>' +
          '<text x="' + (x + 12) + '" y="' + (cy + 12.5) + '">' + esc(trunc(c.label, w - 12 - (c.status && c.status !== "VERIFIED" ? 44 : 0), 10.5)) + '</text>' +
          (c.status && c.status !== "VERIFIED" ? '<text class="chip-flag" x="' + (x + w - 10) + '" y="' + (cy + 12.5) + '" text-anchor="end">' + (c.status === "PARTIAL" ? "partial" : "unverif.") + '</text>' : "") + '</g>';
        pos[c.id] = { x: x + w / 2, y: cy + 8 };
        cy += 21;
      });
    }
    return s + "</g>";
  }

  function controller(el, pos) {
    var token = el.querySelector(".token"), trail = el.querySelector(".trail"), pts = [];
    function find(id) {
      var all = el.querySelectorAll("[data-id]");
      for (var i = 0; i < all.length; i++) if (all[i].getAttribute("data-id") === id) return all[i];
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
        if (e.classList.contains("chip")) e.parentNode.classList.add("o-host");
      },
      markZone: function (zone, outcome) {
        var z = el.querySelector('.zone-bg[data-zone="' + zone + '"]');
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
