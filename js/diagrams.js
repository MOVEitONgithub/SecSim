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

  function renderTopology(container, model, opts) {
    var width = 800, zoneX = 50, zoneW = width - zoneX - 16;
    var y = 16, backgrounds = [], links = [], nodes = [], details = [];
    var pos = Object.create(null);
    var zones = model.cols.slice();
    if (model.cloud) zones.splice(2, 0, model.cloud);

    var height = y + zones.reduce(function (total, zone) {
      return total + 34 + Math.max(1, Math.ceil(zone.items.length / 4)) * 94 + 16;
    }, 0);
    links.push('<path d="M25 46V' + (height - 114) + '" class="topology-spine"/>');
    zones.forEach(function (zone) {
      var rows = Math.max(1, Math.ceil(zone.items.length / 4));
      var zoneH = 34 + rows * 94;
      var middle = y + 30;
      backgrounds.push('<rect class="zone-bg zone-' + zone.key + '" data-zone="' + zone.key + '" x="' + zoneX +
        '" y="' + y + '" width="' + zoneW + '" height="' + zoneH + '" rx="7"/>' +
        '<text class="zone-label" x="' + (zoneX + 14) + '" y="' + (y + 21) + '">' + esc(zone.label) + '</text>');
      pos["zone:" + zone.key] = { x: zoneX + 14, y: middle };
      var dashed = zone.key === "cloud" ? " topology-dashed" : "";
      links.push('<path class="topology-link' + dashed + '" d="M25 ' + middle + 'H' + (zoneX + 16) + 'V' + (middle + (rows - 1) * 94) + '"/>');
      if (!zone.items.length) {
        backgrounds.push('<text class="empty" x="' + (zoneX + 30) + '" y="' + (y + 66) + '">No devices configured</text>');
      }

      zone.items.forEach(function (item, index) {
        var row = Math.floor(index / 4), col = index % 4;
        var count = Math.min(4, zone.items.length - row * 4);
        var x = zoneX + zoneW / 2 + (col - (count - 1) / 2) * 168;
        var rail = middle + row * 94, iconY = rail + 30;
        if (col === count - 1) {
          links.push('<path class="topology-link' + dashed + '" d="M' + (zoneX + 16) + ' ' + rail + 'H' + x + '"/>');
        }
        links.push('<path class="topology-link' + dashed + '" d="M' + x + ' ' + rail + 'V' + (iconY - 18) + '"/>');
        links.push('<circle class="topology-port" cx="' + x + '" cy="' + rail + '" r="3"/>');
        pos[item.id] = { x: x, y: iconY };
        var components = item.chips || [];
        components.forEach(function (component) { pos[component.id] = pos[item.id]; });
        var tip = [item.label];
        if (item.sub) tip.push(item.sub);
        components.forEach(function (component) {
          tip.push(component.label + (component.status && component.status !== "VERIFIED" ? " [" + component.status + "]" : ""));
        });
        if (!components.length && (item.kind === "host" || item.kind === "newhost")) tip.push("No software assignments recorded");
        var detailIndex = details.push(tip) - 1;
        var status = components.some(function (component) { return component.status === "UNVERIFIED"; }) ? "UNVERIFIED"
          : components.some(function (component) { return component.status === "PARTIAL"; }) ? "PARTIAL" : "";
        nodes.push('<g class="node topology-device k-' + item.kind + '" data-id="' + esc(item.id) +
          '" data-detail="' + detailIndex + '" tabindex="0" role="button" aria-label="' + esc(tip.join(". ")) + '">' +
          '<rect class="topology-hit" x="' + (x - 78) + '" y="' + (iconY - 22) + '" width="156" height="69" rx="8"/>' +
          '<g class="device-symbol" transform="translate(' + (x - 18) + ' ' + (iconY - 18) + ')">' +
          topologyIcons[topologyIcon(item)] + '</g>' +
          '<text class="device-name" x="' + x + '" y="' + (iconY + 32) + '">' + esc(trunc(item.label, 164, 12.5)) + '</text>' +
          (status ? '<text class="device-status s-' + status + '" x="' + x + '" y="' + (iconY + 46) + '">' + status + '</text>' : "") +
          components.map(function (component) { return '<g class="chip" data-id="' + esc(component.id) + '"/>'; }).join("") + '</g>');
      });
      y += zoneH + 16;
    });

    container.innerHTML = '<div class="topology-wrap"><div class="topology-scroll"><svg class="diagram topology" xmlns="' + NS +
      '" viewBox="0 0 ' + width + ' ' + height + '" role="group" aria-label="' + esc(opts.title || "Deployment diagram") + '">' +
      backgrounds.join("") + '<g aria-hidden="true">' + links.join("") + '</g>' + nodes.join("") +
      '<polyline class="trail" points=""/><g class="token" style="opacity:0"><circle r="9"/><circle r="4" class="core"/></g>' +
      '</svg></div><div class="device-tooltip" role="tooltip" hidden></div></div>';
    var svg = container.querySelector("svg");
    bindDeviceDetails(container, details);
    return controller(svg, pos);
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
    if (model.deploy) return renderTopology(container, model, opts);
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
        if (e.classList.contains("chip")) {
          e.parentNode.classList.add("o-" + outcome);
        }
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
