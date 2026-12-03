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
  var canvases = Array.from(document.querySelectorAll("[data-architecture]")).map(function (canvas) {
    return { canvas: canvas, ctx: canvas.getContext("2d"), preview: canvas.dataset.architecture === "preview" };
  }).filter(function (surface) { return surface.ctx; });
  var colors, galactic, frame, lastPaint = 0;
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
  function drawNetwork(ctx, time, preview) {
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
    if (preview) {
      node(ctx, 93, 119, "WAN", colors.accent);
      node(ctx, 93, 204, "VPN", colors.secondary);
      node(ctx, 306, 152, "Firewall", colors.accent);
      node(ctx, 527, 103, "App", colors.accent);
      node(ctx, 527, 205, "Data", colors.secondary);
    }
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
    if (galactic) drawOrbit(ctx, w, h, time);
    if (galactic && !surface.preview) return;
    var scale = surface.preview ? w / width : Math.max(w / width, h / height) * .82;
    ctx.translate((w - width * scale) / 2, (h - height * scale) / 2);
    ctx.scale(scale, scale);
    drawNetwork(ctx, time, surface.preview);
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
    var style = getComputedStyle(root);
    colors = {
      accent: style.getPropertyValue("--accent").trim(),
      secondary: style.getPropertyValue("--accent-2").trim(),
      text: style.getPropertyValue("--text").trim(),
      panel: style.getPropertyValue("--panel").trim()
    };
    galactic = root.dataset.theme.startsWith("galactic-");
    var animated = animationSetting.checked && !motion.matches;
    paint(animated ? performance.now() : 0);
    if (animated && !document.hidden) frame = requestAnimationFrame(animate);
  }
  if (!canvases.length) return;
  new MutationObserver(refresh).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-animations"] });
  var preview = canvases.find(function (surface) { return surface.preview; });
  if (preview) new ResizeObserver(refresh).observe(preview.canvas);
  motion.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("resize", refresh);
  refresh();
})();
