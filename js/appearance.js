// Theme settings, optional Easter eggs, and decorative backgrounds.
(function () {
  "use strict";
  var root = document.documentElement;
  var motion = matchMedia("(prefers-reduced-motion: reduce)");
  var settingsDialog = document.getElementById("settingsDialog");
  var themeSetting = document.getElementById("themeSetting");
  var animationSetting = document.getElementById("animationSetting");
  var eggSetting = document.getElementById("eggSetting");

  function readPreference(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }
  function storePreference(key, value) {
    try { localStorage.setItem(key, value); } catch (_) {}
  }
  function applyPreferences() {
    root.dataset.theme = themeSetting.value;
    root.dataset.animations = animationSetting.checked ? "on" : "off";
    root.dataset.easterEggs = eggSetting.checked ? "on" : "off";
  }
  var savedTheme = readPreference("secsim_theme");
  themeSetting.value = Array.from(themeSetting.options).some(function (option) {
    return option.value === savedTheme;
  }) ? savedTheme : "dark";
  animationSetting.checked = readPreference("secsim_theme_animations") !== "off";
  eggSetting.checked = readPreference("secsim_easter_eggs") === "on";
  applyPreferences();
  settingsDialog.addEventListener("change", function () {
    applyPreferences();
    storePreference("secsim_theme", root.dataset.theme);
    storePreference("secsim_theme_animations", root.dataset.animations);
    storePreference("secsim_easter_eggs", root.dataset.easterEggs);
  });
  document.querySelectorAll("[data-open-settings]").forEach(function (button) {
    button.addEventListener("click", function () { settingsDialog.showModal(); });
  });

  var eggMessages = {
    light: "Good morning, network.",
    dark: "Night shift reporting in.",
    hacker: "A packet wearing sunglasses just passed inspection.",
    blueprint: "The network fits on one napkin.",
    "galactic-dark": "A tiny moon has joined the perimeter.",
    "galactic-bright": "The droid says the network is clear."
  };
  document.querySelectorAll(".theme-egg").forEach(function (button) {
    var message = document.createElement("span");
    message.className = "egg-message";
    message.setAttribute("role", "status");
    button.after(message);
    var timer;
    function dismiss() {
      clearTimeout(timer);
      message.textContent = "";
    }
    settingsDialog.addEventListener("change", dismiss);
    document.getElementById("loginForm").addEventListener("submit", dismiss);
    document.getElementById("confirmLogout").addEventListener("click", dismiss);
    button.addEventListener("click", function () {
      if (!eggSetting.checked) return;
      dismiss();
      message.textContent = eggMessages[root.dataset.theme];
      timer = setTimeout(dismiss, 3800);
    });
  });

  var width = 640, height = 300;
  var login = document.getElementById("login");
  var canvases = Array.from(login.querySelectorAll("[data-architecture]")).map(function (canvas) {
    return { canvas: canvas, ctx: canvas.getContext("2d"), preview: canvas.dataset.architecture === "preview" };
  }).filter(function (surface) { return surface.ctx; });
  var colors, theme, frame, lastPaint = 0;
  var codeGlyphs = "0123456789ABCDEF+-<>={}[]";
  var packets = [
    { points: [[93, 119], [179, 119], [179, 152], [306, 152], [416, 152], [416, 103], [527, 103]], period: 4600, offset: .17 },
    { points: [[93, 204], [179, 204], [179, 152], [306, 152], [416, 152], [416, 205], [527, 205]], period: 5700, offset: .64 },
    { points: [[527, 205], [416, 205], [416, 152], [306, 152]], period: 3800, offset: .29 }
  ];
  packets.forEach(function (packet) {
    packet.lengths = packet.points.slice(1).map(function (point, i) {
      return Math.hypot(point[0] - packet.points[i][0], point[1] - packet.points[i][1]);
    });
    packet.length = packet.lengths.reduce(function (total, length) { return total + length; }, 0);
  });
  var stars = Array.from({ length: 100 }, function (_, i) {
    return { x: (i * 139.41 % 997) / 997, y: (i * i * 31.73 % 991) / 991, radius: i % 13 === 0 ? 1.8 : .85 };
  });
  var meshNodes = [
    [.03, .12], [.17, .23], [.32, .08], [.46, .19], [.55, .05],
    [.68, .24], [.84, .11], [.97, .29], [.07, .49], [.23, .46],
    [.42, .62], [.61, .46], [.78, .55], [.93, .64], [.03, .83],
    [.18, .93], [.36, .81], [.53, .92], [.71, .79], [.94, .94]
  ];
  var meshLinks = [
    [0, 1], [0, 8], [1, 2], [1, 8], [1, 9], [2, 3], [2, 9], [3, 4], [3, 5], [3, 10], [4, 5],
    [5, 6], [5, 11], [6, 7], [6, 12], [7, 13], [8, 9], [8, 14], [9, 10], [9, 15], [10, 11],
    [10, 16], [10, 17], [11, 12], [11, 18], [12, 13], [12, 18], [13, 19], [14, 15], [15, 16],
    [16, 17], [17, 18], [18, 19]
  ];
  var radarContacts = [[.22, -.53], [.5, .26], [-.57, .33], [.64, -.38], [-.18, -.72], [-.31, .46]];
  var blueprintTraces = [
    [[.02, .18], [.21, .18], [.21, .1], [.38, .1], [.38, .22], [.52, .22]],
    [[.54, .1], [.7, .1], [.7, .17], [.88, .17], [.88, .31], [.98, .31]],
    [[.03, .48], [.12, .48], [.12, .65], [.28, .65], [.28, .76], [.43, .76]],
    [[.57, .83], [.72, .83], [.72, .67], [.9, .67], [.9, .53], [.98, .53]],
    [[.1, .93], [.33, .93], [.33, .86], [.49, .86], [.49, .92], [.89, .92]]
  ];

  function circle(ctx, x, y, radius) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
  }
  function trace(ctx, points) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    points.slice(1).forEach(function (point) { ctx.lineTo(point[0], point[1]); });
    ctx.stroke();
  }
  function drawPacket(ctx, packet, time, color) {
    var points = packet.points;
    var lengths = packet.lengths;
    var remaining = ((time / packet.period + packet.offset) % 1) * packet.length;
    var segment = 0;
    while (segment < lengths.length - 1 && remaining > lengths[segment]) remaining -= lengths[segment++];
    var start = points[segment], end = points[segment + 1], fraction = remaining / lengths[segment];
    var x = start[0] + (end[0] - start[0]) * fraction, y = start[1] + (end[1] - start[1]) * fraction;
    var pulse = (1 + Math.sin(time / 420 + packet.offset * Math.PI * 2)) / 2;
    ctx.fillStyle = color;
    ctx.globalAlpha = .12 + .12 * pulse;
    circle(ctx, x, y, 7 + 3 * pulse);
    ctx.fill();
    ctx.globalAlpha = 1;
    circle(ctx, x, y, 3.4);
    ctx.fill();
  }
  function node(ctx, x, y, label, accent) {
    var halfWidth = label === "Firewall" ? 60 : 43;
    ctx.fillStyle = colors.panel;
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.roundRect(x - halfWidth, y - 23, 2 * halfWidth, 46, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = colors.text;
    ctx.font = "20px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x, y);
  }
  function drawNetwork(ctx, time) {
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = colors.accent;
    ctx.globalAlpha = .28;
    ctx.setLineDash([5, 6]);
    [201, 399].forEach(function (x) { trace(ctx, [[x, 36], [x, 264]]); });
    ctx.setLineDash([]);
    ctx.globalAlpha = .55;
    packets.slice(0, 2).forEach(function (packet) { trace(ctx, packet.points); });
    ctx.globalAlpha = 1;
    packets.forEach(function (packet, i) { drawPacket(ctx, packet, time, i === 2 ? colors.secondary : colors.accent); });
    node(ctx, 93, 119, "WAN", colors.accent);
    node(ctx, 93, 204, "VPN", colors.secondary);
    node(ctx, 306, 152, "Firewall", colors.accent);
    node(ctx, 527, 103, "App", colors.accent);
    node(ctx, 527, 205, "Data", colors.secondary);
  }
  function drawMesh(ctx, w, h, time) {
    var points = meshNodes.map(function (point, i) {
      return [point[0] * w + Math.sin(time / 3100 + i) * 14, point[1] * h + Math.cos(time / 3700 + i) * 12];
    });
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = colors.accent;
    ctx.globalAlpha = .35;
    meshLinks.forEach(function (link) { trace(ctx, [points[link[0]], points[link[1]]]); });
    ctx.fillStyle = colors.accent;
    points.forEach(function (point, i) {
      ctx.globalAlpha = .09;
      circle(ctx, point[0], point[1], 8 + 3 * Math.sin(time / 1350 + i));
      ctx.fill();
      ctx.globalAlpha = .65;
      circle(ctx, point[0], point[1], 2.8);
      ctx.fill();
    });
    ctx.fillStyle = colors.secondary;
    ctx.globalAlpha = .8;
    meshLinks.forEach(function (link, i) {
      if (i % 4) return;
      var start = points[link[0]], end = points[link[1]];
      var progress = (time / 7900 + i * .27) % 1;
      circle(ctx, start[0] + (end[0] - start[0]) * progress, start[1] + (end[1] - start[1]) * progress, 3);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }
  function drawRadar(ctx, w, h, time) {
    var x = w * .25, y = h * .43, radius = Math.min(w, h) * .45;
    var turn = 2 * Math.PI;
    var angle = (time % 10400) / 10400 * turn - 1.3;
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.accent;
    ctx.globalAlpha = .32;
    [.25, .5, .75, 1].forEach(function (ring) {
      circle(ctx, x, y, radius * ring);
      ctx.stroke();
    });
    ctx.globalAlpha = .2;
    trace(ctx, [[x - radius, y], [x + radius, y]]);
    trace(ctx, [[x, y - radius], [x, y + radius]]);
    ctx.globalAlpha = 1;
    var sweep = ctx.createConicGradient(angle - Math.PI / 3, x, y);
    sweep.addColorStop(0, "transparent");
    sweep.addColorStop(1 / 6, colors.accent + "62");
    sweep.addColorStop(1 / 6, "transparent");
    sweep.addColorStop(1, "transparent");
    ctx.fillStyle = sweep;
    circle(ctx, x, y, radius);
    ctx.fill();
    ctx.globalAlpha = .8;
    trace(ctx, [[x, y], [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]]);
    ctx.fillStyle = colors.secondary;
    radarContacts.forEach(function (contact) {
      var bearing = Math.atan2(contact[1], contact[0]);
      var sinceSweep = (angle - bearing + turn) % turn;
      ctx.globalAlpha = .27 + .62 * Math.exp(-2.5 * sinceSweep);
      circle(ctx, x + radius * contact[0], y + radius * contact[1], 3);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }
  function drawBlueprint(ctx, w, h, time) {
    ctx.strokeStyle = colors.accent;
    ctx.fillStyle = colors.panel;
    ctx.lineWidth = 1.3;
    blueprintTraces.forEach(function (route, i) {
      var points = route.map(function (point) { return [point[0] * w, point[1] * h]; });
      ctx.globalAlpha = .37;
      trace(ctx, points);
      ctx.globalAlpha = .8;
      ctx.setLineDash([7, 29]);
      ctx.lineDashOffset = -((time / 40 + i * 12) % 36);
      trace(ctx, points);
      ctx.setLineDash([]);
      [points[0], points[points.length - 1]].forEach(function (point) {
        ctx.fillRect(point[0] - 4, point[1] - 4, 8, 8);
        ctx.strokeRect(point[0] - 4, point[1] - 4, 8, 8);
      });
    });
    ctx.globalAlpha = .34;
    for (var x = 24; x < w - 16; x += 24) {
      var tick = x % 96 === 0 ? 11 : 5;
      trace(ctx, [[x, 14], [x, 14 + tick]]);
      trace(ctx, [[x, h - 14], [x, h - 14 - tick]]);
    }
    ctx.globalAlpha = 1;
  }
  function drawCodeRain(ctx, w, h, time) {
    var columnWidth = 16, lineHeight = 15;
    ctx.font = "13px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (var column = 0, x = 8; x < w; column++, x += columnWidth) {
      var trail = 9 + (column * 13 % 17);
      var speed = 28 + (column * 29 % 57);
      var travel = h + trail * lineHeight;
      var distance = (column * 181.7 % travel) + time * speed / 1000;
      var head = distance % travel;
      var step = Math.floor(distance / lineHeight);
      for (var offset = 0; offset < trail; offset++) {
        var y = head - offset * lineHeight;
        if (y < -lineHeight || y > h + lineHeight) continue;
        var glyph = Math.abs((step - offset) * 7 + column * 23) % codeGlyphs.length;
        ctx.fillStyle = offset === 0 ? colors.text : colors.accent;
        ctx.globalAlpha = offset === 0 ? .95 : .66 * (1 - offset / trail) ** 1.6;
        ctx.fillText(codeGlyphs[glyph], x, y);
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawOrbit(ctx, w, h, time) {
    stars.forEach(function (star, i) {
      ctx.globalAlpha = .32 + .34 * (1 + Math.sin(time / 1500 + i)) / 2;
      ctx.fillStyle = i % 3 === 0 ? colors.accent : colors.secondary;
      circle(ctx, star.x * w, star.y * h, star.radius);
      ctx.fill();
    });
    ctx.save();
    ctx.translate(w * .68, h * .48);
    ctx.rotate(-.33);
    ctx.strokeStyle = colors.accent;
    ctx.globalAlpha = .42;
    [0.36, 0.49, 0.63].forEach(function (radius) {
      ctx.beginPath();
      ctx.ellipse(0, 0, w * radius, h * radius * .7, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
    var angle = time / 8500 + 2.1;
    ctx.globalAlpha = .9;
    ctx.fillStyle = colors.secondary;
    circle(ctx, Math.cos(angle) * w * .49, Math.sin(angle) * h * .49 * .7, 2.4);
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  var loginBackgrounds = {
    light: drawMesh,
    dark: drawRadar,
    blueprint: drawBlueprint,
    hacker: drawCodeRain,
    "galactic-dark": drawOrbit,
    "galactic-bright": drawOrbit
  };
  function draw(surface, time) {
    var canvas = surface.canvas, ctx = surface.ctx;
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    var density = Math.min(devicePixelRatio || 1, 2);
    var pixelsWide = Math.round(w * density), pixelsHigh = Math.round(h * density);
    if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
    }
    ctx.setTransform(pixelsWide / w, 0, 0, pixelsHigh / h, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!surface.preview) {
      (loginBackgrounds[theme] || drawRadar)(ctx, w, h, time);
      return;
    }
    if (theme.startsWith("galactic-")) drawOrbit(ctx, w, h, time);
    var scale = w / width;
    ctx.translate((w - width * scale) / 2, (h - height * scale) / 2);
    ctx.scale(scale, scale);
    drawNetwork(ctx, time);
  }
  function paint(time) {
    canvases.forEach(function (surface) { draw(surface, time); });
  }
  function animate(time) {
    if (time - lastPaint >= 32) {
      paint(time);
      lastPaint = time;
    }
    frame = requestAnimationFrame(animate);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    if (document.hidden || login.classList.contains("hidden")) return;
    var style = getComputedStyle(root);
    colors = {
      accent: style.getPropertyValue("--accent").trim(),
      secondary: style.getPropertyValue("--accent-2").trim(),
      text: style.getPropertyValue("--text").trim(),
      panel: style.getPropertyValue("--panel").trim()
    };
    theme = root.dataset.theme;
    var animated = animationSetting.checked && !motion.matches;
    paint(animated ? performance.now() : 0);
    if (animated) frame = requestAnimationFrame(animate);
  }
  if (!canvases.length) return;
  var observer = new MutationObserver(refresh);
  observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-animations"] });
  observer.observe(login, { attributes: true, attributeFilter: ["class"] });
  var preview = canvases.find(function (surface) { return surface.preview; });
  if (preview) new ResizeObserver(refresh).observe(preview.canvas);
  motion.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("resize", refresh);
  refresh();
})();
