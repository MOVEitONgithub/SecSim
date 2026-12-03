// SecSim AI project assistant: a chat icon on the Projects page.
// Describe a project and the assistant proposes a create / modify / delete. NOTHING changes until
// you confirm in the pop-up. Requests go to the local server (tools/serve.mjs), which holds the
// OpenAI key from .env; the key never reaches the browser.
// Token economy: short fixed prompt (server side), strict JSON answers, a one-line index of
// projects, full detail only for projects named in your message, and only the last few turns.
(function () {
  "use strict";
  var API = window.SecSimProjects;
  if (!API) return;
  var status = { enabled: false, model: "", checked: false }, history = [], busy = false, totals = { in: 0, out: 0 }, pending = null;

  // ---------- DOM ----------
  var fab = el("button", { id: "chatFab", className: "chat-fab", type: "button", hidden: true, title: "AI project assistant", "aria-label": "Open the AI project assistant" });
  fab.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg>';
  var panel = el("section", { id: "chatPanel", className: "chat-panel", hidden: true, role: "dialog", "aria-label": "AI project assistant" });
  panel.innerHTML = '<header class="chat-head"><div><strong>Project assistant</strong><div class="chat-sub" id="chatSub"></div></div>' +
    '<button class="ghost small" type="button" id="chatClose" aria-label="Close the assistant">✕</button></header>' +
    '<div class="chat-log" id="chatLog" aria-live="polite"></div>' +
    '<form class="chat-form" id="chatForm"><textarea id="chatInput" rows="2" placeholder="Describe a new project, or ask to rename, change or delete one…" aria-label="Message"></textarea>' +
    '<button class="primary" type="submit" id="chatSend">Send</button></form>' +
    '<div class="chat-foot" id="chatFoot">Every change needs your confirmation in a pop-up.</div>';
  var dlg = el("dialog", { id: "chatConfirm", className: "app-dialog chat-confirm" });
  dlg.innerHTML = '<h2 id="chatConfirmTitle"></h2><p class="muted" id="chatConfirmLead"></p><ul id="chatConfirmList"></ul><ul class="chat-warn" id="chatConfirmWarn"></ul>' +
    '<div class="dialog-actions"><button class="ghost" type="button" id="chatCancel">Cancel</button><button class="primary" type="button" id="chatOk">Confirm</button></div>';
  document.body.appendChild(fab); document.body.appendChild(panel); document.body.appendChild(dlg);
  var log = byId("chatLog"), input = byId("chatInput");

  function el(tag, props) { var e = document.createElement(tag); Object.keys(props).forEach(function (k) { if (k === "className" || k === "hidden" || k === "type" || k === "id" || k === "title") e[k] = props[k]; else e.setAttribute(k, props[k]); }); return e; }
  function byId(id) { return document.getElementById(id); }
  function say(role, text, meta) {
    var m = el("div", { className: "chat-msg " + role });
    m.textContent = text;
    if (meta) { var s = el("div", { className: "chat-meta" }); s.textContent = meta; m.appendChild(s); }
    log.appendChild(m); log.scrollTop = log.scrollHeight;
  }

  // ---------- Visibility: only on the Projects page ----------
  document.addEventListener("secsim:view", function (e) {
    var onProjects = e.detail === "projects";
    fab.hidden = !onProjects;
    if (!onProjects) { panel.hidden = true; fab.classList.remove("open"); }
  });
  fab.addEventListener("click", function () {
    panel.hidden = !panel.hidden; fab.classList.toggle("open", !panel.hidden);
    if (!panel.hidden) { checkStatus(); input.focus(); }
  });
  byId("chatClose").addEventListener("click", function () { panel.hidden = true; fab.classList.remove("open"); fab.focus(); });

  function checkStatus() {
    if (status.checked) return;
    status.checked = true;
    if (!/^https?:$/.test(location.protocol)) return offline("You opened SecSim as a file.");
    fetch("api/chat/status").then(function (r) { return r.ok ? r.json() : Promise.reject(); }).then(function (s) {
      status.enabled = !!s.enabled; status.model = s.model || "";
      if (!status.enabled) return offline("The local server is running, but OPENAI_API_KEY is missing in .env.");
      byId("chatSub").textContent = "Model: " + status.model;
      if (!log.children.length) say("bot", 'Hi! Describe a customer and I will propose a new project, for example: "Create a project for a 200-person bank with a DMZ web server, two internal Windows servers and a firewall." I can also rename, change or delete projects. You confirm every change.');
    }).catch(function () { offline("The AI assistant needs the local server."); });
  }
  function offline(why) {
    byId("chatSub").textContent = "Offline";
    input.disabled = true; byId("chatSend").disabled = true;
    say("bot", why + " To use the assistant: put OPENAI_API_KEY=... in the .env file, run  node tools/serve.mjs  in the project folder, then open http://localhost:8787. The rest of SecSim works without it.");
  }

  // ---------- Compact context (keeps tokens low) ----------
  function compact(id) {
    var st = API.get(id), c = st.customer, z = c.zones || {};
    return ["id: " + id, "name: " + (c.projectName || ""), "company: " + (c.company || ""), "description: " + String(c.description || "").slice(0, 300),
      "zones: " + ["dmz", "internal", "cloud"].filter(function (k) { return z[k]; }).join(","),
      "servers: " + (c.servers || []).map(function (s) { return s.name + "(" + [s.role, s.zone, s.cpu + "c/" + s.ramGB + "GB/" + s.diskGB + "GB", s.os].join(",") + ")"; }).join("; "),
      "devices: " + (c.network || []).map(function (n) { return n.name + "(" + n.type + "," + n.zone + ")"; }).join("; "),
      "tools: " + (c.tools || []).map(function (t) { return t.name + "(" + t.category + ")"; }).join("; "),
      "products: " + ((st.proposed && st.proposed.products) || []).join(",")].join("\n");
  }
  function context(text) {
    var list = API.list(), low = text.toLowerCase();
    var lines = ["Project index (id | name | company):"].concat(list.map(function (p) { return p.id + " | " + p.name + " | " + p.company; }));
    var named = list.filter(function (p) {
      return low.indexOf(p.id.toLowerCase()) >= 0 || (p.name.length > 2 && low.indexOf(p.name.toLowerCase()) >= 0) || (p.company.length > 2 && low.indexOf(p.company.toLowerCase().replace(/\s*\(fictional\)/, "")) >= 0);
    }).slice(0, 2);
    named.forEach(function (p) { lines.push("", "Details of " + p.id + ":", compact(p.id)); });
    return lines.join("\n");
  }

  // ---------- Send ----------
  byId("chatForm").addEventListener("submit", function (e) { e.preventDefault(); send(); });
  input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
  function send() {
    var text = input.value.trim();
    if (!text || busy || !status.enabled) return;
    input.value = ""; say("user", text);
    history.push({ role: "user", content: text });
    busy = true; byId("chatSend").disabled = true;
    var thinking = el("div", { className: "chat-msg bot pending" }); thinking.textContent = "Thinking…"; log.appendChild(thinking);
    fetch("api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history.slice(-6), context: context(text) }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "HTTP " + r.status); return j; }); })
      .then(function (j) {
        var res = j.result || {}, u = j.usage || {};
        totals.in += u.prompt_tokens || 0; totals.out += u.completion_tokens || 0;
        history.push({ role: "assistant", content: res.reply || "" }); // store only the short reply, not the JSON, to save tokens
        thinking.remove();
        say("bot", res.reply || "(no reply)", u.prompt_tokens != null ? "Tokens: " + u.prompt_tokens + " in / " + u.completion_tokens + " out · session " + totals.in + " / " + totals.out : "");
        if (res.action && res.action.type && res.action.type !== "none") propose(res.action);
      })
      .catch(function (err) { thinking.remove(); say("bot error", "Sorry, that failed: " + err.message); })
      .then(function () { busy = false; byId("chatSend").disabled = false; input.focus(); });
  }

  // ---------- Validate the proposal and ask for confirmation ----------
  var ZONES = ["dmz", "internal", "cloud"], DZONES = ["perimeter", "dmz", "internal", "cloud"], DTYPES = ["router", "firewall", "switch"];
  function cat() { return API.catalog(); }
  function productName(id) { var p = cat().products.filter(function (x) { return x.id === id; })[0]; return p ? p.name : id; }
  function validProduct(id) { return cat().products.some(function (p) { return p.id === id; }); }
  function validCategory(c) { return !!cat().genericControls[c] && c[0] !== "_"; }
  function int(n) { n = Math.round(Number(n)); return isFinite(n) && n > 0 ? n : null; }
  function cleanServer(s) {
    return { name: String(s.name || "").trim() || "SRV", role: String(s.role || ""), zone: ZONES.indexOf(s.zone) >= 0 ? s.zone : "internal",
      cpu: int(s.cpu), ramGB: int(s.ramGB), diskGB: int(s.diskGB), os: String(s.os || "") };
  }
  function cleanDevice(d) { return { name: String(d.name || "").trim() || "Device", type: DTYPES.indexOf(d.type) >= 0 ? d.type : "switch", zone: DZONES.indexOf(d.zone) >= 0 ? d.zone : "internal" }; }
  function srvLine(s) { return s.name + " (" + [s.role, s.zone, (s.cpu || "?") + " cores / " + (s.ramGB || "?") + " GB / " + (s.diskGB || "?") + " GB", s.os].filter(Boolean).join(", ") + ")"; }
  function find(list, name) { var n = String(name || "").toLowerCase(); return list.findIndex(function (x) { return String(x.name || "").toLowerCase() === n; }); }

  function propose(a) {
    var lines = [], warn = [], plan;
    if (a.type === "create") {
      var p = a.project;
      if (!p) return say("bot error", "The proposal had no project details, so nothing was proposed.");
      var st = API.blank(), c = st.customer;
      c.projectName = String(p.projectName || "").trim() || "Untitled project"; c.company = String(p.company || "").trim(); c.description = String(p.description || "");
      c.zones = { dmz: !!(p.zones && p.zones.dmz), internal: !!(p.zones && p.zones.internal), cloud: !!(p.zones && p.zones.cloud) };
      c.servers = (p.servers || []).map(cleanServer); c.network = (p.network || []).map(cleanDevice);
      c.tools = (p.tools || []).filter(function (t) { if (!validCategory(t.category)) { warn.push("Skipped tool with unknown category: " + t.name); return false; } return true; }).map(function (t) { return { name: String(t.name || t.category), category: t.category }; });
      (p.products || []).forEach(function (id) {
        if (!validProduct(id)) return warn.push("Skipped unknown product: " + id);
        if (st.proposed.products.indexOf(id) < 0) { st.proposed.products.push(id); st.proposed.components[id] = API.defaultComponents(id); }
      });
      lines.push("Name: " + c.projectName, "Company: " + (c.company || "(none)"), "Zones: " + (ZONES.filter(function (z) { return c.zones[z]; }).join(", ") || "none"));
      if (c.description) lines.push("Requirements: " + c.description.slice(0, 200) + (c.description.length > 200 ? "…" : ""));
      c.servers.forEach(function (s) { lines.push("Server: " + srvLine(s)); if (!s.cpu || !s.ramGB || !s.diskGB) warn.push(s.name + ": some sizes are unknown; fill them in before the hardware check."); });
      c.network.forEach(function (d) { lines.push("Device: " + d.name + " (" + d.type + ", " + d.zone + ")"); });
      c.tools.forEach(function (t) { lines.push("Current tool: " + t.name + " (" + cat().genericControls[t.category].label + ")"); });
      st.proposed.products.forEach(function (id) { lines.push("Proposed product: " + productName(id)); });
      plan = { type: "create", state: st, title: "Create this project?", lead: "A new project will be added to this browser.", done: "Created project " + c.projectName + "." };
    } else {
      var id = a.projectId, cur = id ? API.get(id) : null;
      if (!cur) return say("bot error", "I could not find project \"" + (id || "?") + "\". Nothing was changed.");
      var name = cur.customer.projectName || id;
      if (a.type === "delete") {
        lines.push("Project: " + name + (cur.customer.company ? " (" + cur.customer.company + ")" : ""), "Its saved changes in this browser will be removed.");
        plan = { type: "delete", id: id, title: "Delete this project?", lead: "This cannot be undone.", done: "Deleted project " + name + ".", danger: true };
      } else {
        var st2 = JSON.parse(JSON.stringify(cur)), c2 = st2.customer;
        (a.ops || []).forEach(function (o) {
          var t = o.text == null ? "" : String(o.text), i;
          switch (o.op) {
            case "set_name": lines.push("Rename: " + c2.projectName + " → " + t); c2.projectName = t; break;
            case "set_company": lines.push("Company: " + (c2.company || "(none)") + " → " + t); c2.company = t; break;
            case "set_description": lines.push("Requirements text replaced"); c2.description = t; break;
            case "set_zone": if (ZONES.indexOf(t) < 0) { warn.push("Unknown zone: " + t); break; } c2.zones[t] = !!o.flag; lines.push((o.flag ? "Enable" : "Disable") + " zone: " + t); break;
            case "add_server": if (!o.server) break; var s = cleanServer(o.server); if (find(c2.servers, s.name) >= 0) { warn.push("Server " + s.name + " already exists; not added."); break; } c2.servers.push(s); lines.push("Add server: " + srvLine(s)); break;
            case "remove_server": i = find(c2.servers, t); if (i < 0) { warn.push("No server named " + t + "."); break; } c2.servers.splice(i, 1);
              Object.keys(st2.proposed.placement || {}).forEach(function (k) { if (st2.proposed.placement[k] === t) delete st2.proposed.placement[k]; }); lines.push("Remove server: " + t); break;
            case "add_device": if (!o.device) break; var d = cleanDevice(o.device); if (find(c2.network, d.name) >= 0) { warn.push("Device " + d.name + " already exists; not added."); break; } c2.network.push(d); lines.push("Add device: " + d.name + " (" + d.type + ", " + d.zone + ")"); break;
            case "remove_device": i = find(c2.network, t); if (i < 0) { warn.push("No device named " + t + "."); break; } c2.network.splice(i, 1); lines.push("Remove device: " + t); break;
            case "add_tool": if (!o.tool || !validCategory(o.tool.category)) { warn.push("Tool skipped: unknown category."); break; } c2.tools.push({ name: String(o.tool.name || o.tool.category), category: o.tool.category }); lines.push("Add current tool: " + o.tool.name); break;
            case "remove_tool": i = find(c2.tools, t); if (i < 0) { warn.push("No tool named " + t + "."); break; } c2.tools.splice(i, 1); lines.push("Remove current tool: " + t); break;
            case "add_product": if (!validProduct(t)) { warn.push("Unknown product: " + t); break; } if (st2.proposed.products.indexOf(t) < 0) { st2.proposed.products.push(t); st2.proposed.components[t] = API.defaultComponents(t); lines.push("Add proposed product: " + productName(t)); } break;
            case "remove_product": i = st2.proposed.products.indexOf(t); if (i < 0) { warn.push("Product not in the proposal: " + t); break; } st2.proposed.products.splice(i, 1); lines.push("Remove proposed product: " + productName(t)); break;
          }
        });
        if (!lines.length) return say("bot", "No valid change to make" + (warn.length ? ": " + warn.join(" ") : ".") + " Nothing was changed.");
        plan = { type: "modify", id: id, state: st2, title: "Apply these changes?", lead: "Project: " + name, done: "Updated project " + (c2.projectName || name) + "." };
      }
    }
    pending = plan;
    byId("chatConfirmTitle").textContent = plan.title;
    byId("chatConfirmLead").textContent = plan.lead;
    fill(byId("chatConfirmList"), lines); fill(byId("chatConfirmWarn"), warn);
    var ok = byId("chatOk");
    ok.textContent = plan.type === "delete" ? "Delete project" : plan.type === "create" ? "Create project" : "Apply changes";
    ok.className = plan.danger ? "danger-button" : "primary";
    dlg.showModal();
  }
  function fill(ul, items) { ul.innerHTML = ""; items.forEach(function (t) { var li = document.createElement("li"); li.textContent = t; ul.appendChild(li); }); }

  byId("chatCancel").addEventListener("click", function () { dlg.close(); if (pending) say("bot", "Cancelled. Nothing was changed."); pending = null; });
  dlg.addEventListener("cancel", function () { if (pending) say("bot", "Cancelled. Nothing was changed."); pending = null; });
  byId("chatOk").addEventListener("click", function () {
    var p = pending; pending = null; dlg.close();
    if (!p) return;
    try {
      if (p.type === "create") API.create(p.state);
      else if (p.type === "modify") API.update(p.id, p.state);
      else if (p.type === "delete") API.remove(p.id);
      say("bot done", "✓ " + p.done);
      history.push({ role: "assistant", content: "(confirmed) " + p.done });
    } catch (e) { say("bot error", "Could not save in this browser: " + e.message); }
    fab.hidden = false; panel.hidden = false;
  });
})();
