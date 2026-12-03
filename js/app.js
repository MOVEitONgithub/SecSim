// SecSim app: login gate, forms, product picker, diagrams, hardware check, attack simulation.
// Data comes from data/bundle.js (generated from data/catalog.json + data/examples.json).
(function () {
  "use strict";
  var cfg = window.APP_CONFIG || {};
  var APP = cfg.APP_NAME || "SecSim";
  var USER = cfg.USER_NAME || "Guest";
  var LU = cfg.LOGIN_USER || "admin";
  var LP = cfg.LOGIN_PASSWORD || "admin";
  var SESSION_KEY = "secsim_session";
  var LEGACY_STATE_KEY = "secsim_state_v1";
  var PROJECTS_KEY = "secsim_projects_v1";
  var $ = function (id) { return document.getElementById(id); };

  document.title = APP;
  document.querySelectorAll("[data-app-name]").forEach(function (el) { el.textContent = APP; });
  document.getElementById("who").textContent = USER;

  var eventTimer, eventReturnFocus;
  var eventPopup = $("eventPopup");
  function dismissEvent() {
    clearTimeout(eventTimer);
    if (eventPopup.contains(document.activeElement) && eventReturnFocus && eventReturnFocus.isConnected) eventReturnFocus.focus();
    eventPopup.hidden = true;
    $("eventStatus").textContent = "";
  }
  function notify(title, detail, isError) {
    clearTimeout(eventTimer);
    if (!eventPopup.contains(document.activeElement)) eventReturnFocus = document.activeElement;
    $("eventTitle").textContent = title;
    $("eventDetail").textContent = detail || "";
    $("eventStatus").textContent = detail ? title + ". " + detail : title;
    eventPopup.classList.toggle("event-error", Boolean(isError));
    eventPopup.hidden = false;
    if (!isError) {
      eventTimer = setTimeout(function () {
        if (!eventPopup.contains(document.activeElement)) dismissEvent();
      }, 6500);
    }
  }
  $("dismissEvent").addEventListener("click", dismissEvent);

  // ---------------- Login (client-side demo gate, NOT security) ----------------
  var loginEl = document.getElementById("login"), appEl = document.getElementById("app");
  function show(loggedIn) {
    loginEl.classList.toggle("hidden", loggedIn);
    appEl.classList.toggle("hidden", !loggedIn);
    if (loggedIn) { initApp(); showProjects(); }
  }
  function remember(v) { try { v ? sessionStorage.setItem(SESSION_KEY, "1") : sessionStorage.removeItem(SESSION_KEY); } catch (e) {} }
  function remembered() { try { return sessionStorage.getItem(SESSION_KEY) === "1"; } catch (e) { return false; } }
  document.getElementById("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var u = document.getElementById("user").value.trim(), p = document.getElementById("pass").value;
    if (u === LU && p === LP) {
      $("err").textContent = "";
      $("pass").value = "";
      remember(true);
      show(true);
      notify("Signed in");
    } else {
      $("err").textContent = "Incorrect username or password.";
      notify("Sign-in failed", $("err").textContent, true);
    }
  });
  document.getElementById("logout").addEventListener("click", function () {
    $("logoutDialog").showModal();
  });
  $("confirmLogout").addEventListener("click", function () {
    $("logoutDialog").close();
    remember(false); document.getElementById("pass").value = ""; stopAnim(); stopPathAnim(); show(false);
    $("user").focus();
    notify("Logged out");
  });

  // ---------------- Data and state ----------------
  var DATA = window.SECSIM_DATA, M = window.SecSimModel, DG = window.SecSimDiagrams;
  var CAT = DATA && DATA.catalog, EX = DATA && DATA.examples.examples;
  var IDX = CAT ? M.index(CAT) : null;
  var state = null, projects, started = false;

  function defaultProjectName(ex) {
    return ex ? ex.label.replace(/^\d+\.\s*/, "") : "Untitled project";
  }
  function stateFromExample(ex) {
    return {
      exampleId: ex.id,
      createdAt: ex.created, createdBy: ex.createdBy,
      customer: {
        projectName: defaultProjectName(ex),
        company: ex.company,
        description: ex.story,
        zones: { dmz: ex.zones.indexOf("dmz") >= 0, internal: ex.zones.indexOf("internal") >= 0, cloud: ex.zones.indexOf("cloud") >= 0 },
        servers: JSON.parse(JSON.stringify(ex.servers)), network: JSON.parse(JSON.stringify(ex.network)), tools: JSON.parse(JSON.stringify(ex.tools)),
        logical: ex.logical ? JSON.parse(JSON.stringify(ex.logical)) : undefined
      },
      proposed: JSON.parse(JSON.stringify(ex.proposed)),
      includeUnverified: false
    };
  }
  function blankState() {
    return { exampleId: null, customer: { projectName: "", company: "", description: "", zones: { dmz: true, internal: true, cloud: false }, servers: [], network: [], tools: [] },
      proposed: { products: [], components: {}, placement: {} }, includeUnverified: false };
  }
  function persistProjects(next) {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
  }
  function save() {
    try {
      persistProjects(projects);
      $("saveStatus").textContent = "Saved";
      return true;
    } catch (_) {
      $("saveStatus").textContent = "Could not save to this browser";
      return false;
    }
  }
  function loadProjects() {
    try {
      var stored = JSON.parse(localStorage.getItem(PROJECTS_KEY));
      if (stored && typeof stored === "object" && !Array.isArray(stored)) return stored;
      var legacy = JSON.parse(localStorage.getItem(LEGACY_STATE_KEY));
      if (legacy && legacy.customer && legacy.proposed) {
        return { [legacy.exampleId || "custom-1"]: legacy };
      }
    } catch (_) {}
    return {};
  }

  // ---------------- Helpers ----------------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function badge(status) { return '<span class="badge ' + esc(status) + '" title="' + esc((CAT.meta.statuses[status] || "Assumed capability of a generic tool category; confirm against the real product.")) + '">' + esc(status) + "</span>"; }
  function srcLinks(ids) {
    return (ids || []).map(function (id, i) {
      var s = CAT.sources[id];
      if (!s) return "";
      return s.url ? '<a class="src" href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(s.title + " (accessed " + s.accessed + ")") + '">[' + (i + 1) + "]</a>"
        : '<span class="src" title="' + esc(s.title + " (document, no web link)") + '">[' + (i + 1) + "]</span>";
    }).join("");
  }
  function fact(f, prefix) {
    if (!f) return "";
    return '<div class="fact">' + (prefix ? "<b>" + esc(prefix) + "</b> " : "") + esc(f.text || (f.value ? f.value.join(", ") : "")) + " " + badge(f.status) + srcLinks(f.sources) +
      (f.note ? '<span class="why">' + esc(f.note) + "</span>" : "") + "</div>";
  }
  function vendorName(id) { return (CAT.vendors.filter(function (v) { return v.id === id; })[0] || {}).name || id; }
  function hwText(hw) {
    if (!hw) return "No customer hardware (cloud service or vendor appliance).";
    function t(x) { return x ? [x.cpu != null ? x.cpu + " CPU" : "CPU ?", x.ramGB != null ? x.ramGB + " GB RAM" : "RAM ?", x.diskGB != null ? x.diskGB + " GB disk" : "disk ?"].join(" / ") : "not published"; }
    return "Min: " + t(hw.min) + " · Rec: " + t(hw.rec) + (hw.os && hw.os.length ? " · Platforms: " + hw.os.join(", ") : "");
  }
  // ---------------- App init and tabs ----------------
  function initApp() {
    if (started) return;
    started = true;
    if (!CAT) return;
    projects = loadProjects();
    try { if (localStorage.getItem("secsim_card_view") === "list") cardView = "list"; } catch (_) {}
    $("projectsButton").addEventListener("click", showProjects);
    $("saveProject").addEventListener("click", function () {
      if (save()) notify("Project saved");
      else notify("Save failed", $("saveStatus").textContent, true);
    });
    $("clearDateYes").addEventListener("click", function () {
      $("clearDateDialog").close();
      if (state && state.createdAt) {
        // Keep the original date as the sort key so the card keeps its place.
        state.sortAt = state.createdAt;
        state.createdAt = "";
        if (save()) notify("Creation date cleared");
        else notify("Save failed", $("saveStatus").textContent, true);
      }
      renderCustomer();
    });
    $("clearDateNo").addEventListener("click", function () { $("clearDateDialog").close(); });
    $("confirmRemoveLayout").addEventListener("click", function () {
      $("removeLayoutDialog").close();
      state.customer.logical = null;
      if (save()) notify("Channel layout removed");
      else notify("Save failed", $("saveStatus").textContent, true);
      renderCustomer();
    });
    var creationDialog = $("createProjectDialog");
    var creationForm = $("createProjectForm");
    $("cancelCreateProject").addEventListener("click", function () { creationDialog.close(); });
    creationForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var fields = new FormData(creationForm);
      var project = blankState();
      project.customer.projectName = fields.get("projectName").trim();
      project.customer.company = fields.get("company").trim();
      project.createdAt = new Date().toISOString();
      project.createdBy = USER;
      var n = 1;
      while (projects["custom-" + n]) n++;
      var id = "custom-" + n;
      var next = Object.assign({}, projects, { [id]: project });
      try {
        persistProjects(next);
      } catch (_) {
        $("createProjectError").textContent = "Could not create the project in this browser.";
        $("createProjectError").hidden = false;
        return;
      }
      projects = next;
      resetCardFilter();
      creationDialog.close();
      openProject(id, true);
      notify("Project created", project.customer.projectName || "Untitled project");
    });
    var dialog = $("deleteProjectDialog");
    $("confirmDeleteProject").addEventListener("click", function () {
      var id = dialog.dataset.project;
      var next = Object.assign({}, projects);
      // Keep deleted examples hidden when the picker reads the bundled examples.
      if (EX.some(function (ex) { return ex.id === id; })) next[id] = null;
      else delete next[id];
      try {
        persistProjects(next);
      } catch (_) {
        var error = $("deleteProjectError");
        error.hidden = false;
        error.textContent = "Could not delete the project from this browser. Please try again.";
        return;
      }
      projects = next;
      dialog.close();
      showProjects();
      notify("Project deleted");
    });
    $("projectCards").addEventListener("input", function (e) { if (e.target.id === "cardSearch") { cardQuery = e.target.value; applyCardFilter(); } });
    $("projectCards").addEventListener("change", function (e) { if (e.target.id === "cardFilter") { cardType = e.target.value; applyCardFilter(); } });
    $("projectCards").addEventListener("click", function (e) {
      var view = e.target.closest("button[data-card-view]");
      if (view) {
        cardView = view.dataset.cardView;
        applyCardView();
        try { localStorage.setItem("secsim_card_view", cardView); } catch (_) {}
        return;
      }
      var remove = e.target.closest("button[data-delete-project]");
      if (remove) {
        dialog.dataset.project = remove.dataset.deleteProject;
        $("deleteProjectName").textContent = remove.closest(".project-tile").querySelector("strong").textContent;
        $("deleteProjectError").hidden = true;
        dialog.showModal();
        return;
      }
      var button = e.target.closest("button[data-project]");
      if (!button) return;
      if (button.dataset.project === "new") {
        creationForm.reset();
        $("createProjectError").hidden = true;
        creationDialog.showModal();
      } else {
        openProject(button.dataset.project);
      }
    });
    $("tabs").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-tab]");
      if (b) switchTab(b.getAttribute("data-tab"));
    });
  }
  function showProjects() {
    stopAnim();
    stopPathAnim();
    $("workspace").classList.add("hidden");
    $("projectsButton").hidden = true;
    $("projects").classList.remove("hidden");
    if (!CAT) {
      $("projectCards").innerHTML = '<p>Data bundle not found. Run <code>node tools/build-data.mjs</code> and reload.</p>';
      return;
    }
    renderCards();
    window.scrollTo(0, 0);
    $("welcome").focus();
  }
  // Centered create buttons, then projects and notes in the selected layout.
  function renderCards() {
    var html = '<div class="create-row">' +
      '<button class="project-card new-project" type="button" data-project="new"><span class="project-plus" aria-hidden="true">+</span><strong>New project</strong></button>' +
      '<button class="project-card new-project" type="button" data-note-new="1"><span class="project-plus" aria-hidden="true">+</span><strong>New note</strong></button></div>';
    var items = [], stamped = false;
    function when(id, st, fallback) {
      // Projects saved before creation times existed get stamped once, keeping their relative order.
      if (st && st.createdAt === undefined && !st.sortAt) { st.createdAt = new Date(Date.now() + items.length).toISOString(); st.createdBy = st.createdBy || USER; stamped = true; }
      return st && (st.createdAt || st.sortAt) ? st : fallback;
    }
    EX.filter(function (ex) { return projects[ex.id] !== null; }).forEach(function (ex) {
      var st = projects[ex.id], meta = st && (st.createdAt || st.sortAt) ? st : { createdAt: ex.created, createdBy: ex.createdBy };
      var customer = st ? st.customer : ex;
      items.push({ type: "project", text: searchText([customer.projectName ?? defaultProjectName(ex), customer.company, meta.createdBy, customer.description, ex.goal]),
        t: meta.createdAt || meta.sortAt, html: projectCard(ex.id, customer.projectName ?? defaultProjectName(ex), customer.company, ex.goal, meta.createdBy, meta.createdAt) });
    });
    Object.keys(projects).filter(function (id) { return projects[id] && !EX.some(function (ex) { return ex.id === id; }); })
      .sort(function (x, y) { return (parseInt(x.replace(/\D/g, ""), 10) || 0) - (parseInt(y.replace(/\D/g, ""), 10) || 0); })
      .forEach(function (id) {
        var st = projects[id], meta = when(id, st, st), customer = st.customer;
        items.push({ type: "project", text: searchText([customer.projectName, customer.company, meta.createdBy, customer.description]),
          t: meta.createdAt || meta.sortAt, html: projectCard(id, customer.projectName ?? (customer.company || defaultProjectName()), customer.company, null, meta.createdBy, meta.createdAt) });
      });
    if (stamped) { try { persistProjects(projects); } catch (_) {} }
    if (window.SecSimNotes) items = items.concat(window.SecSimNotes.cards(listProjects()));
    items.sort(function (x, y) { return Date.parse(x.t) - Date.parse(y.t); });
    cardItems = items;
    $("projectCards").innerHTML = html + searchBar() + '<div class="project-grid" id="cardGrid"></div>';
    applyCardView();
    applyCardFilter();
  }
  // Only the results re-render while typing, so the search field keeps focus.
  var cardItems = [], cardQuery = "", cardType = "all", cardView = "grid";
  function searchText(parts) { return parts.filter(Boolean).join(" ").toLowerCase(); }
  function resetCardFilter() { cardQuery = ""; cardType = "all"; }
  function searchBar() {
    return '<div class="search-row" role="search"><div class="search-box">' +
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
      '<input type="search" id="cardSearch" placeholder="Search projects and notes" aria-label="Search projects and notes" autocomplete="off" value="' + esc(cardQuery) + '"></div>' +
      '<div class="card-controls"><select id="cardFilter" aria-label="Show">' + [["all", "All items"], ["project", "Projects only"], ["note", "Notes only"]].map(function (o) {
        return '<option value="' + o[0] + '"' + (cardType === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
      }).join("") + '</select><div class="card-view-switch" role="group" aria-label="Results view">' +
      '<button class="ghost" type="button" data-card-view="grid" aria-label="Grid view" title="Grid view" aria-controls="cardGrid">' +
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg></button>' +
      '<button class="ghost" type="button" data-card-view="list" aria-label="List view" title="List view" aria-controls="cardGrid">' +
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11"/></svg></button>' +
      '</div></div><span class="muted" id="cardCount" role="status"></span></div>';
  }
  function applyCardView() {
    $("cardGrid").classList.toggle("list-view", cardView === "list");
    $("projectCards").querySelectorAll("[data-card-view]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.cardView === cardView));
    });
  }
  function applyCardFilter() {
    var grid = $("cardGrid");
    if (!grid) return;
    var words = cardQuery.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = cardItems.filter(function (i) { return (cardType === "all" || i.type === cardType) && words.every(function (w) { return (i.text || "").indexOf(w) >= 0; }); });
    grid.innerHTML = shown.length ? shown.map(function (i) { return i.html; }).join("") : "";
    grid.classList.toggle("is-empty", !shown.length);
    if (!shown.length) grid.innerHTML = '<p class="no-results">No matches. Try different words, or choose "All items".</p>';
    $("cardCount").textContent = cardQuery || cardType !== "all" ? "Showing " + shown.length + " of " + cardItems.length : "";
  }
  function byLine(by, when) {
    if (!by && !when) return "";
    var d = when ? new Date(when) : null, date = d && !isNaN(d) ? d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
    return '<span class="card-by">By ' + esc(by || "unknown") + (date ? " · " + esc(date) : "") + "</span>";
  }
  window.SecSimNotesHost = { resetFilter: resetCardFilter, byLine: byLine, user: function () { return USER; }, refresh: function () { if (!$("projects").classList.contains("hidden")) renderCards(); }, projects: function () { return listProjects(); }, openProject: function (id) { openProject(id); }, notify: notify };
  function listProjects() {
    var out = EX.filter(function (ex) { return projects[ex.id] !== null; }).map(function (ex) {
      return { id: ex.id, name: (projects[ex.id] && projects[ex.id].customer.projectName) || defaultProjectName(ex) };
    });
    Object.keys(projects).forEach(function (id) {
      if (projects[id] && !EX.some(function (ex) { return ex.id === id; })) out.push({ id: id, name: projects[id].customer.projectName || projects[id].customer.company || "Untitled project" });
    });
    return out;
  }
  var FOLDER = '<svg class="card-icon" viewBox="0 0 32 24" width="32" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="22" height="15" rx="2"/><path d="M8 7V4a2 2 0 0 1 2-2h18a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-4"/></svg>';
  function projectCard(id, name, company, goal, by, when) {
    var title = esc(name || "Untitled project");
    return '<div class="project-tile"><button class="project-card" type="button" data-project="' + esc(id) + '"' + (goal ? ' title="' + esc("Learning goal: " + goal) + '"' : "") + ">" + FOLDER + "<strong>" +
      title + '</strong><span>' + esc(company || "Company name pending") + '</span>' + byLine(by, when) + '</button>' +
      '<button class="ghost project-delete" type="button" data-delete-project="' + esc(id) + '" aria-label="Delete ' + title + '">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/></svg></button></div>';
  }
  function openProject(id, alreadySaved) {
    var ex = EX.find(function (example) { return example.id === id; });
    state = projects[id] || (projects[id] = stateFromExample(ex));
    // Projects saved before channel layouts existed: adopt the example's layout once (null = removed on purpose).
    if (ex && ex.logical && state.customer && state.customer.logical === undefined) { state.customer.logical = JSON.parse(JSON.stringify(ex.logical)); save(); }
    if (state.createdAt === undefined && !state.sortAt) { state.createdAt = ex && ex.created ? ex.created : new Date().toISOString(); }
    if (!state.createdBy) { state.createdBy = ex && ex.createdBy ? ex.createdBy : USER; }
    var customer = state.customer;
    customer.projectName ??= ex ? defaultProjectName(ex) : customer.company || "";
    customer.description ??= ex ? ex.story : "";
    $("projects").classList.add("hidden");
    $("workspace").classList.remove("hidden");
    $("projectsButton").hidden = false;
    if (alreadySaved) $("saveStatus").textContent = "Saved";
    else save();
    switchTab("customer");
    window.scrollTo(0, 0);
    $("projectHeading").focus();
  }
  function switchTab(t) {
    stopAnim(); stopPathAnim();
    document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-tab") === t); });
    document.querySelectorAll(".tab").forEach(function (s) {
      s.classList.toggle("hidden", s.id !== "tab-" + t);
      // Diagrams and Attack both draw lanes with the same element ids; keep only the visible one.
      if (s.id !== "tab-" + t && (s.id === "tab-diagrams" || s.id === "tab-attack" || s.id === "tab-paths")) s.innerHTML = "";
    });
    render(t);
  }
  function updateProjectHeading() {
    $("projectHeading").textContent = state.customer.projectName || "Untitled project";
    $("companyLine").textContent = state.customer.company;
  }
  function render(t) {
    updateProjectHeading();
    ({ customer: renderCustomer, products: renderProducts, diagrams: renderDiagrams, hardware: renderHardware, attack: renderAttack, paths: renderPaths, export: renderExport, sources: renderSources })[t]();
  }

  // ---------------- 1. Customer ----------------
  var ZONES_SRV = ["dmz", "internal", "cloud"], ZONES_NET = ["perimeter", "dmz", "internal", "cloud"], NET_TYPES = ["router", "firewall", "switch"];
  function opts(list, v, labels) { return list.map(function (o) { return '<option value="' + esc(o) + '"' + (o === v ? " selected" : "") + ">" + esc(labels ? labels[o] : o) + "</option>"; }).join(""); }
  function renderExport() {
    var panel = $("tab-export"), buttons = panel.querySelectorAll("[data-format]");
    $("exportStatus").textContent = "";
    panel.onclick = async function (event) {
      var button = event.target.closest("[data-format]");
      if (!button || button.disabled) return;
      buttons.forEach(function (b) { b.disabled = true; });
      var project = state;
      $("exportStatus").textContent = "Preparing your project report…";
      try {
        await window.SecSimReport.download(button.dataset.format, JSON.parse(JSON.stringify(project)), CAT);
        if (project === state && !appEl.classList.contains("hidden")) {
          $("exportStatus").textContent = "Download ready.";
          notify(button.dataset.format.toUpperCase() + " report ready");
        }
      } catch (error) {
        if (project === state && !appEl.classList.contains("hidden")) {
          $("exportStatus").textContent = "Export failed. " + error.message;
          notify("Export failed", error.message, true);
        }
      } finally {
        buttons.forEach(function (b) { b.disabled = false; });
      }
    };
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function dayValue(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function withDay(iso, day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day), old = new Date(iso);
    if (!m) return null;
    if (isNaN(old)) old = new Date();
    return new Date(+m[1], +m[2] - 1, +m[3], old.getHours(), old.getMinutes(), old.getSeconds()).toISOString();
  }
  function renderCustomer() {
    var c = state.customer;
    var catLabels = {}; Object.keys(CAT.genericControls).forEach(function (k) { if (k[0] !== "_") catLabels[k] = CAT.genericControls[k].label; });
    var devNames = c.network.map(function (n) { return n.name; }), srvNames = c.servers.map(function (s) { return s.name; });
    function sel(path, value, options, labels, blank) {
      return '<select data-path="' + path + '">' + (blank !== undefined ? '<option value="">' + esc(blank) + "</option>" : "") +
        options.map(function (o) { return '<option value="' + esc(o) + '"' + (o === value ? " selected" : "") + ">" + esc(labels ? labels[o] || o : o) + "</option>"; }).join("") + "</select>";
    }
    var h = '<div class="panel"><h3>Project details</h3><div class="grid2 project-details">' +
      '<label>Project name<input data-path="projectName" value="' + esc(c.projectName) + '"></label>' +
      '<label>Company name<input data-path="company" value="' + esc(c.company) + '"></label>' +
      '<label>Owner (created by)<input data-meta="createdBy" value="' + esc(state.createdBy || "") + '" placeholder="Who owns this project"></label>' +
      '<label>Created on<span class="note-link-row"><input type="date" data-meta="createdAt" value="' + esc(dayValue(state.createdAt)) + '">' +
        '<button class="ghost small" type="button" data-clear-date="1"' + (state.createdAt ? "" : " disabled") + ' title="Hide the creation date on the project card">Clear date</button></span>' +
        (state.createdAt ? "" : '<span class="muted" style="font-size:12px">No date: the card shows only the owner. Pick a date to show one again.</span>') + '</label>' +
      '<label class="project-description">Description (written requirements)<textarea data-path="description" rows="5">' + esc(c.description) + '</textarea></label></div></div>';
    h += '<div class="panel"><h3>Network zones</h3><p class="hint">Enter what the customer has today. The Internet and Perimeter zones always exist.</p><div class="row">' +
      ["dmz", "internal", "cloud"].map(function (z) { return '<label class="row" style="gap:5px"><input type="checkbox" data-zone="' + z + '"' + (c.zones[z] ? " checked" : "") + "> " + ({ dmz: "DMZ", internal: "Internal / datacentre", cloud: "Cloud / IaaS" })[z] + "</label>"; }).join("") + "</div></div>";

    h += '<div class="panel"><h3>Servers</h3><p class="hint">For a virtualisation host, enter its <b>spare</b> capacity and the hypervisor as the OS (e.g. "VMware ESXi 8.0"). Components placed on it run as separate VMs. <b>Plugs into</b> sets the switch the server is cabled to; it is used in the deployment diagram.</p><table class="t"><thead><tr><th>Name</th><th>Role</th><th>Zone</th><th>CPU cores</th><th>RAM GB</th><th>Disk GB</th><th>OS / hypervisor</th><th>Plugs into</th><th></th></tr></thead><tbody>' +
      c.servers.map(function (s, i) {
        return "<tr><td><input data-path=\"servers." + i + '.name" value="' + esc(s.name) + '"></td><td><input data-path="servers.' + i + '.role" value="' + esc(s.role) + '"></td><td>' + sel("servers." + i + ".zone", s.zone, ZONES_SRV) + "</td>" +
          ["cpu", "ramGB", "diskGB"].map(function (k) { return '<td class="num"><input type="number" min="0" data-num="1" data-path="servers.' + i + "." + k + '" value="' + esc(s[k]) + '"></td>'; }).join("") +
          '<td><input data-path="servers.' + i + '.os" value="' + esc(s.os) + '"></td><td>' + sel("servers." + i + ".switch", s.switch || "", devNames, null, "(default)") + '</td><td><button class="ghost small" data-del="servers.' + i + '">Remove</button></td></tr>';
      }).join("") + '</tbody></table><button class="ghost small" data-add="servers" style="margin-top:8px">+ Add server</button></div>';

    h += '<div class="grid2"><div class="panel"><h3>Network devices</h3><p class="hint"><b>Uplink</b> is the device each one is cabled to (the edge router usually uplinks to "Internet"). "(default)" lets SecSim infer it, and the diagram shows inferred links as dotted.</p><table class="t"><thead><tr><th>Name</th><th>Type</th><th>Zone</th><th>Uplink</th><th></th></tr></thead><tbody>' +
      c.network.map(function (n, i) {
        return '<tr><td><input data-path="network.' + i + '.name" value="' + esc(n.name) + '"></td><td>' + sel("network." + i + ".type", n.type, NET_TYPES) + "</td><td>" + sel("network." + i + ".zone", n.zone, ZONES_NET) +
          "</td><td>" + sel("network." + i + ".uplink", n.uplink || "", ["Internet"].concat(devNames.filter(function (d) { return d !== n.name; })), null, "(default)") + '</td><td><button class="ghost small" data-del="network.' + i + '">Remove</button></td></tr>';
      }).join("") + '</tbody></table><button class="ghost small" data-add="network" style="margin-top:8px">+ Add device</button></div>';

    h += '<div class="panel"><h3>Current security tools</h3><p class="hint">Pick the closest category. Each category\'s capabilities are <span class="badge ASSUMED">ASSUMED</span> for a typical tool and are kept in the proposed lane too, unless you tick "Retired". <b>Runs on</b> places the tool on a server or device in the deployment diagram.</p><table class="t"><thead><tr><th>Name</th><th>Category</th><th>Runs on</th><th title="Removed in the proposed architecture">Retired</th><th></th></tr></thead><tbody>' +
      c.tools.map(function (t, i) {
        var g = CAT.genericControls[t.category];
        return '<tr><td><input data-path="tools.' + i + '.name" value="' + esc(t.name) + '"><span class="muted" style="font-size:11.5px">' + esc(g ? (g.caps.length ? "Assumed: " + g.caps.map(function (x) { return x.cap + " (" + x.outcome + ")"; }).join(", ") : (g.risk || "No modelled protective capability.")) : "") + "</span></td><td>" + sel("tools." + i + ".category", t.category, Object.keys(catLabels), catLabels) +
          "</td><td>" + sel("tools." + i + ".host", t.host || "", srvNames.concat(devNames), null, "(not recorded)") + '</td><td><input type="checkbox" data-retire="' + i + '"' + (t.retired ? " checked" : "") + '></td><td><button class="ghost small" data-del="tools.' + i + '">Remove</button></td></tr>';
      }).join("") + '</tbody></table><button class="ghost small" data-add="tools" style="margin-top:8px">+ Add tool</button></div></div>';

    h += logicalEditor(c, sel);
    var el = $("tab-customer");
    el.innerHTML = h;
    el.onchange = function (e) {
      var t = e.target, p = t.getAttribute("data-path");
      if (t.hasAttribute("data-meta")) {
        // Owner and creation date live on the project itself, not in the customer data.
        if (t.getAttribute("data-meta") === "createdBy") { state.createdBy = t.value.trim() || USER; t.value = state.createdBy; }
        else {
          var iso = withDay(state.createdAt || state.sortAt, t.value);
          if (iso) { var hadNone = !state.createdAt; state.createdAt = iso; delete state.sortAt; if (hadNone) { save(); renderCustomer(); return; } }
          else t.value = dayValue(state.createdAt);
        }
      }
      else if (t.hasAttribute("data-zone")) { state.customer.zones[t.getAttribute("data-zone")] = t.checked; }
      else if (t.hasAttribute("data-retire")) { state.customer.tools[+t.getAttribute("data-retire")].retired = t.checked; }
      else if (p) {
        var parts = p.split("."), o = state.customer;
        for (var i = 0; i < parts.length - 1; i++) { if (o[parts[i]] == null) o[parts[i]] = {}; o = o[parts[i]]; }
        var key = parts[parts.length - 1];
        var oldName = (parts[0] === "servers" || parts[0] === "network") && key === "name" ? o.name : null;
        var v = t.hasAttribute("data-num") ? (t.value === "" ? null : Number(t.value)) : t.hasAttribute("data-list") ? t.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean) : t.value;
        o[key] = v;
        if (oldName != null && oldName !== t.value) renameRefs(parts[0], oldName, t.value);
        if ((parts[0] === "tools" && key === "category") || oldName != null || parts[0] === "logical") { save(); renderCustomer(); return; }
      }
      save(); updateProjectHeading();
    };
    el.onclick = function (e) {
      var t = e.target;
      if (t.hasAttribute("data-clear-date")) { $("clearDateDialog").showModal(); return; }
      if (t.hasAttribute("data-logical-create")) { state.customer.logical = defaultLogical(); save(); renderCustomer(); return; }
      if (t.hasAttribute("data-logical-remove")) { $("removeLayoutDialog").showModal(); return; }
      if (t.hasAttribute("data-add")) {
        var k = t.getAttribute("data-add"), arr = getPath(state.customer, k), L = state.customer.logical;
        var item = k === "servers" ? { name: "SRV-" + (state.customer.servers.length + 1), role: "", zone: "internal", cpu: 4, ramGB: 16, diskGB: 200, os: "Windows Server 2022" }
          : k === "network" ? { name: "Device " + (state.customer.network.length + 1), type: "switch", zone: "internal" }
          : k === "tools" ? { name: "New tool", category: "firewall" }
          : k === "logical.columns" ? { key: "col" + (L.columns.length + 1) + "-" + Date.now().toString(36).slice(-3), label: "New zone", tone: "internal" }
          : k === "logical.rows" ? "Channel " + (L.rows.length + 1)
          : k === "logical.blocks" ? { id: "b-" + Date.now().toString(36), label: "New block", col: L.columns[0] ? L.columns[0].key : "", row: 0 }
          : k === "logical.links" ? [L.blocks[0] ? L.blocks[0].id : "", L.blocks[1] ? L.blocks[1].id : ""] : null;
        if (arr && item !== null) arr.push(item);
        save(); renderCustomer();
      } else if (t.hasAttribute("data-del")) {
        var d = t.getAttribute("data-del"), cut = d.lastIndexOf("."), list = getPath(state.customer, d.slice(0, cut)), idx = +d.slice(cut + 1);
        var removed = list.splice(idx, 1)[0], LG = state.customer.logical;
        if (d.indexOf("servers.") === 0) Object.keys(state.proposed.placement).forEach(function (k) { if (state.proposed.placement[k] === removed.name) delete state.proposed.placement[k]; });
        if (d.indexOf("logical.blocks.") === 0) LG.links = LG.links.filter(function (l) { return l[0] !== removed.id && l[1] !== removed.id; });
        if (d.indexOf("logical.columns.") === 0) { var gone = LG.blocks.filter(function (b) { return b.col === removed.key; }).map(function (b) { return b.id; });
          LG.blocks = LG.blocks.filter(function (b) { return b.col !== removed.key; }); LG.links = LG.links.filter(function (l) { return gone.indexOf(l[0]) < 0 && gone.indexOf(l[1]) < 0; }); }
        if (d.indexOf("logical.rows.") === 0) { var gr = LG.blocks.filter(function (b) { return (b.row || 0) === idx; }).map(function (b) { return b.id; });
          LG.blocks = LG.blocks.filter(function (b) { return (b.row || 0) !== idx; }); LG.blocks.forEach(function (b) { if ((b.row || 0) > idx) b.row--; });
          LG.links = LG.links.filter(function (l) { return gr.indexOf(l[0]) < 0 && gr.indexOf(l[1]) < 0; }); }
        save(); renderCustomer();
      }
    };
  }
  function getPath(o, path) { path.split(".").forEach(function (k) { o = o == null ? o : o[k]; }); return o; }
  // Keep references consistent when a server or device is renamed.
  function renameRefs(kind, oldName, newName) {
    var c = state.customer;
    if (kind === "servers") {
      Object.keys(state.proposed.placement).forEach(function (k) { if (state.proposed.placement[k] === oldName) state.proposed.placement[k] = newName; });
      c.tools.forEach(function (t) { if (t.host === oldName) t.host = newName; });
      if (c.logical) c.logical.blocks.forEach(function (b) { b.refs = (b.refs || []).map(function (r) { return r === "srv-" + oldName ? "srv-" + newName : r; }); });
    } else {
      c.network.forEach(function (n) { if (n.uplink === oldName) n.uplink = newName; });
      c.servers.forEach(function (s) { if (s.switch === oldName) s.switch = newName; });
      c.tools.forEach(function (t) { if (t.host === oldName) t.host = newName; });
    }
  }
  function defaultLogical() {
    var z = state.customer.zones, cols = [{ key: "external", label: "External", tone: "internet" }, { key: "perimeter", label: "Perimeter", tone: "perimeter" }];
    if (z.dmz) cols.push({ key: "dmz", label: "DMZ", tone: "dmz" });
    if (z.internal) cols.push({ key: "internal", label: "Internal network", tone: "internal" }, { key: "data", label: "Data and identity", tone: "data" });
    if (z.cloud) cols.push({ key: "cloud", label: "Cloud", tone: "cloud" });
    var has = function (k) { return cols.some(function (c) { return c.key === k; }); };
    return { columns: cols, rows: ["Channel 1"], blocks: [], links: [], caption: "",
      zoneMap: { internet: "external", perimeter: "perimeter", dmz: has("dmz") ? "dmz" : "perimeter", internal: has("internal") ? "internal" : cols[cols.length - 1].key,
        endpoint: has("internal") ? "internal" : "external", cloud: has("cloud") ? "cloud" : has("data") ? "data" : cols[cols.length - 1].key } };
  }
  function logicalEditor(c, sel) {
    var L = c.logical;
    if (!L) return '<div class="panel"><h3>Block diagram: channels and flows</h3><p class="hint">This project uses the automatic zone view. Create a channel layout to draw the block diagram like a slide: zone columns, one row per channel, arrows between the actual blocks, and the assumed gaps in red.</p><button class="primary" data-logical-create="1">Create channel layout</button></div>';
    var colKeys = L.columns.map(function (x) { return x.key; }), colLabels = {}; L.columns.forEach(function (x) { colLabels[x.key] = x.label; });
    var rowIdx = L.rows.map(function (_, i) { return String(i); }), rowLabels = {}; L.rows.forEach(function (r, i) { rowLabels[i] = (i + 1) + ". " + r; });
    var blockIds = L.blocks.map(function (b) { return b.id; }), blockLabels = {}; L.blocks.forEach(function (b) { blockLabels[b.id] = b.label; });
    var TONES = ["internet", "perimeter", "dmz", "internal", "data", "cloud"];
    var h = '<div class="panel"><h3>Block diagram: channels and flows</h3><p class="hint">Columns are zones, rows are channels (for example chatbot, API, email). Each block sits in one column and row; a second block in the same cell uses slot 1. Arrows follow the <b>Flows</b> list. A <b>gap</b> is an assumed weakness: list the capabilities that would close it (for example <code>edr-detect</code>, <code>dlp-email</code>), and the proposed lane shows it as closed only when a selected product provides one. <b>Stands for</b> links a block to diagram ids (<code>srv-NAME</code>, <code>tool-N</code>, <code>endpoints</code>, <code>internet</code>) so the attack and path animations land on it.</p>';
    h += '<div class="grid2"><div><div class="dlabel">Columns (zones)</div><table class="t"><tbody>' + L.columns.map(function (x, i) {
      return '<tr><td><input data-path="logical.columns.' + i + '.label" value="' + esc(x.label) + '"></td><td>' + sel("logical.columns." + i + ".tone", x.tone, TONES) + '</td><td><button class="ghost small" data-del="logical.columns.' + i + '">Remove</button></td></tr>';
    }).join("") + '</tbody></table><button class="ghost small" data-add="logical.columns">+ Column</button></div>';
    h += '<div><div class="dlabel">Rows (channels)</div><table class="t"><tbody>' + L.rows.map(function (r, i) {
      return '<tr><td><input data-path="logical.rows.' + i + '" value="' + esc(r) + '"></td><td><button class="ghost small" data-del="logical.rows.' + i + '">Remove</button></td></tr>';
    }).join("") + '</tbody></table><button class="ghost small" data-add="logical.rows">+ Row</button>' +
      '<div class="dlabel" style="margin-top:10px">Physical zone → column (used by animations)</div><div class="row">' + ["internet", "perimeter", "dmz", "internal", "endpoint", "cloud"].map(function (pz) {
        return '<label class="aitem">' + pz + sel("logical.zoneMap." + pz, (L.zoneMap || {})[pz] || "", colKeys, colLabels, "-") + "</label>";
      }).join("") + "</div></div></div>";
    h += '<div class="dlabel" style="margin-top:12px">Blocks</div><table class="t"><thead><tr><th>Label</th><th>Column</th><th>Row</th><th>Slot</th><th>Gap (red note)</th><th>Capabilities that close it</th><th>Stands for</th><th></th></tr></thead><tbody>' + L.blocks.map(function (b, i) {
      return '<tr><td><input data-path="logical.blocks.' + i + '.label" value="' + esc(b.label) + '"></td><td>' + sel("logical.blocks." + i + ".col", b.col, colKeys, colLabels) + "</td><td>" +
        '<select data-num="1" data-path="logical.blocks.' + i + '.row">' + rowIdx.map(function (r) { return '<option value="' + r + '"' + (+r === (b.row || 0) ? " selected" : "") + ">" + esc(rowLabels[r]) + "</option>"; }).join("") + "</select></td>" +
        '<td class="num"><input type="number" min="0" max="3" data-num="1" data-path="logical.blocks.' + i + '.slot" value="' + esc(b.slot || 0) + '"></td>' +
        '<td><input data-path="logical.blocks.' + i + '.gap.text" value="' + esc(b.gap ? b.gap.text : "") + '" placeholder="none"></td>' +
        '<td><input data-list="1" data-path="logical.blocks.' + i + '.gap.caps" value="' + esc(b.gap && b.gap.caps ? b.gap.caps.join(", ") : "") + '"></td>' +
        '<td><input data-list="1" data-path="logical.blocks.' + i + '.refs" value="' + esc((b.refs || []).join(", ")) + '"></td><td><button class="ghost small" data-del="logical.blocks.' + i + '">Remove</button></td></tr>';
    }).join("") + '</tbody></table><button class="ghost small" data-add="logical.blocks">+ Block</button>';
    h += '<div class="dlabel" style="margin-top:12px">Flows (arrows)</div><table class="t"><tbody>' + L.links.map(function (l, i) {
      return "<tr><td>" + sel("logical.links." + i + ".0", l[0], blockIds, blockLabels) + '</td><td class="muted">→</td><td>' + sel("logical.links." + i + ".1", l[1], blockIds, blockLabels) + '</td><td><button class="ghost small" data-del="logical.links.' + i + '">Remove</button></td></tr>';
    }).join("") + '</tbody></table><button class="ghost small" data-add="logical.links">+ Flow</button>';
    h += '<div class="row" style="margin-top:12px"><label class="aitem" style="flex:1">Caption under the diagram<input data-path="logical.caption" value="' + esc(L.caption || "") + '"></label><button class="ghost small" data-logical-remove="1">Remove channel layout</button></div></div>';
    return h;
  }

  // ---------------- 2. Products ----------------
  function renderProducts() {
    var sel = state.proposed.products;
    var h = '<div class="panel"><h3>Pick the proposed products</h3><p class="hint">Products marked <b>in depth</b> list their components; switch optional components on or off. Single-block products have a basic verified description only. Every fact links to its source; the numbers in brackets open the vendor page.</p></div><div class="vendors">';
    CAT.vendors.forEach(function (v) {
      h += '<div class="vendor"><h4>' + esc(v.name) + "</h4>";
      CAT.products.filter(function (p) { return p.vendor === v.id; }).forEach(function (p) {
        var on = sel.indexOf(p.id) >= 0, comps = state.proposed.components[p.id] || M.defaultComponents(p);
        h += '<div class="prod' + (on ? " on" : "") + '"><div class="prod-h"><input type="checkbox" id="p-' + p.id + '" data-prod="' + p.id + '"' + (on ? " checked" : "") + '><label for="p-' + p.id + '">' + esc(p.name) + '</label><span class="tag">' + (p.depth === "deep" ? "in depth" : "single block") + "</span></div>" +
          (p.formerly ? '<div class="muted" style="font-size:12px">Formerly: ' + esc(p.formerly) + "</div>" : "") +
          fact(p.description) + (p.deploymentModes ? fact({ text: p.deploymentModes.value.join(", "), status: p.deploymentModes.status, sources: p.deploymentModes.sources, note: p.deploymentModes.note }, "Deployment:") : "") +
          "<details" + (on && p.depth === "deep" ? " open" : "") + "><summary>Components (" + p.components.length + ")" + (p.ports && p.ports.length ? ", ports" : "") + ", capabilities</summary>";
        p.components.forEach(function (c) {
          var cOn = comps.indexOf(c.id) >= 0;
          h += '<div class="comp"><label><input type="checkbox" data-comp="' + p.id + "|" + c.id + '"' + (cOn ? " checked" : "") + (on && p.depth === "deep" ? "" : " disabled") + "> " + esc(c.name) + "</label>" +
            ' <span class="where">' + esc({ onprem: "customer-hosted", cloud: "vendor cloud", endpoint: "per endpoint", appliance: "vendor appliance" }[c.placement]) + (c.optional ? " · optional" : "") + "</span>" +
            fact(c.role) + (c.hw ? fact({ text: hwText(c.hw), status: c.hw.status, sources: c.hw.sources, note: c.hw.note }, "Hardware:") : "") +
            (c.colocate ? fact({ text: "Co-location rules", status: c.colocate.status, sources: c.colocate.sources, note: c.colocate.note }) : "") + "</div>";
        });
        if (p.ports && p.ports.length) h += '<table class="t"><thead><tr><th>From</th><th>To</th><th>Port</th><th>Purpose</th><th></th></tr></thead><tbody>' +
          p.ports.map(function (x) { return "<tr><td>" + esc(x.from) + "</td><td>" + esc(x.to) + "</td><td>" + esc(x.port) + "</td><td>" + esc(x.purpose) + "</td><td>" + badge(x.status) + srcLinks(x.sources) + "</td></tr>"; }).join("") + "</tbody></table>";
        h += '<div class="dlabel">Modelled capabilities</div>' + ((p.capabilities || []).map(function (cp) {
          return fact({ text: cp.cap + " → " + cp.outcome + (cp.requires ? " (requires " + cp.requires.text + ")" : ""), status: cp.status, sources: cp.sources, note: cp.note });
        }).join("") || '<div class="muted">None modelled.</div>') + "</details></div>";
      });
      h += "</div>";
    });
    var el = $("tab-products");
    el.innerHTML = h + "</div>";
    el.onchange = function (e) {
      var t = e.target;
      if (t.hasAttribute("data-prod")) {
        var pid = t.getAttribute("data-prod"), i = state.proposed.products.indexOf(pid);
        if (t.checked && i < 0) { state.proposed.products.push(pid); if (!state.proposed.components[pid]) state.proposed.components[pid] = M.defaultComponents(IDX.products[pid]); }
        if (!t.checked && i >= 0) state.proposed.products.splice(i, 1);
      } else if (t.hasAttribute("data-comp")) {
        var pc = t.getAttribute("data-comp").split("|"), list = state.proposed.components[pc[0]] || M.defaultComponents(IDX.products[pc[0]]);
        state.proposed.components[pc[0]] = t.checked ? list.concat([pc[1]]).filter(function (x, k, a) { return a.indexOf(x) === k; }) : list.filter(function (x) { return x !== pc[1]; });
      }
      save(); renderProducts();
    };
  }

  // ---------------- 3. Diagrams ----------------
  var uid = 0;
  function legend() {
    return '<div class="legend"><span><i style="border-color:var(--cur)"></i>Current tool (assumed)</span><span><i style="border-color:var(--prop)"></i>Proposed component</span><span><i style="border-color:var(--cable);border-style:dashed"></i>Network device</span><span><i style="border-color:var(--border)"></i>Asset / server</span>' +
      '<span><i style="border-color:var(--ok)"></i>Blocked</span><span><i style="border-color:var(--det)"></i>Detected</span><span><i style="border-color:var(--warn)"></i>Partial</span><span><i style="border-color:var(--bad)"></i>Missed</span></div>';
  }
  function layoutToggle() {
    return '<div class="row" style="margin-top:10px"><span class="muted">Layout:</span><button class="ghost small" data-layout="side">Side by side</button><button class="ghost small" data-layout="stacked">Stacked (larger diagrams)</button></div>';
  }
  function lanesClass(tab) { var l = (state.layout || {})[tab] || "side"; return "lanes" + (l === "stacked" ? " stacked" : ""); }
  function bindLayout(tab) {
    var el = $("tab-" + tab);
    if (el.getAttribute("data-layout-bound")) return;
    el.setAttribute("data-layout-bound", "1");
    el.addEventListener("click", function (e) {
      var b = e.target.closest("[data-layout]");
      if (!b) return;
      state.layout = state.layout || {}; state.layout[tab] = b.getAttribute("data-layout"); save();
      document.querySelector("#tab-" + tab + " .lanes").className = lanesClass(tab);
    });
  }
  function cableLegend() {
    function ln(dash) { return '<svg width="30" height="8" aria-hidden="true"><line x1="0" y1="4" x2="30" y2="4" stroke="currentColor" stroke-width="2"' + (dash ? ' stroke-dasharray="' + dash + '"' : "") + "/></svg>"; }
    return '<div class="cable-legend"><span>' + ln("") + 'Recorded link</span><span>' + ln("2 3") + 'Default link (not recorded: set Uplink / Plugs into in the Customer tab)</span><span>' + ln("5 4") + "Over the Internet, logical or planned</span></div>";
  }
  function laneHtml(lane, extra) {
    return '<div class="panel lane ' + lane + '"><h3><span class="dot"></span>' + (lane === "current" ? "Current architecture" : "Proposed architecture") + '</h3>' +
      '<div class="dlabel">Block diagram (channels and flows)</div><div id="' + lane + '-block"></div>' +
      '<div class="dlabel">Deployment diagram (physical devices, how they are cabled, and what runs where)</div>' + cableLegend() + '<div id="' + lane + '-deploy"></div>' + (extra || "") + "</div>";
  }
  function drawLanes() {
    var out = {};
    ["current", "proposed"].forEach(function (lane) {
      out[lane] = {
        block: DG.render($(lane + "-block"), M.blockModel(state, CAT, lane), { uid: ++uid, title: lane + " block diagram", srcLinks: srcLinks }),
        deploy: DG.render($(lane + "-deploy"), M.deployModel(state, CAT, lane), { uid: ++uid, title: lane + " deployment diagram" })
      };
    });
    return out;
  }
  function renderDiagrams() {
    $("tab-diagrams").innerHTML = '<div class="panel"><h3>Current vs proposed</h3><p class="hint">The proposed lane keeps every current tool except those marked "Retired". Hover, focus, or select a deployment icon to see device details and assigned software. Deployment links show logical zone flow. Badges flag components with partial or unverified information.</p>' + legend() + layoutToggle() + "</div>" +
      '<div class="' + lanesClass("diagrams") + '">' + laneHtml("current") + laneHtml("proposed") + "</div>";
    drawLanes();
    bindLayout("diagrams");
  }

  // ---------------- 4. Hardware check ----------------
  function renderHardware() {
    var hw = M.hardwareCheck(state, CAT), servers = state.customer.servers;
    var onprem = M.selectedComps(state, CAT).filter(function (x) { return x.c.placement === "onprem"; });
    var h = '<div class="panel"><h3>Placement: which host runs each customer-hosted component</h3><p class="hint">Requirements of everything on one host are summed. A red ✖ means a documented <b>minimum</b> exceeds the host. ▲ means it fits the minimum but not the recommended size, or the co-location is undocumented. ? means the vendor publishes no figure (Unverified).</p>';
    if (!onprem.length) h += '<div class="muted">No customer-hosted components in the selection. Everything selected is cloud-delivered, an endpoint agent or a vendor appliance.</div>';
    else h += '<table class="t"><thead><tr><th>Component</th><th>Product</th><th>Documented minimum / recommended</th><th>Host</th></tr></thead><tbody>' + onprem.map(function (x) {
      var cur = state.proposed.placement[x.c.id] || "";
      return "<tr><td>" + esc(x.c.name) + "</td><td>" + esc(x.p.name) + '</td><td style="font-size:12px">' + esc(hwText(x.c.hw)) + " " + (x.c.hw ? badge(x.c.hw.status) + srcLinks(x.c.hw.sources) : "") + '</td><td><select data-place="' + x.c.id + '"><option value="">Not placed</option>' +
        servers.map(function (s) { return '<option value="' + esc(s.name) + '"' + (cur === s.name ? " selected" : "") + ">" + esc(s.name + " (" + s.cpu + "c/" + s.ramGB + "GB/" + s.diskGB + "GB)") + "</option>"; }).join("") +
        '<option value="__new__"' + (cur === "__new__" ? " selected" : "") + ">New host (to provision)</option></select></td></tr>";
    }).join("") + "</tbody></table>";
    h += "</div>";

    h += '<div class="grid2"><div class="panel"><h3>Per product</h3>' + (hw.products.length ? hw.products.map(function (p) {
      var label = { fit: "All documented prerequisites fit", warn: "Warning: a documented prerequisite exceeds the inventory", belowrec: "Fits the documented minimum; review recommendations", unknown: "Fits where documented, but some figures are unverified", none: "No customer hardware needed (cloud service or endpoint agent)" }[p.kind];
      return '<div style="margin-bottom:10px"><b>' + esc(p.p.name) + '</b><br><span class="pill ' + p.kind + '">' + label + "</span>" +
        p.problems.map(function (t) { return '<div class="issue ' + t.level + '">' + esc(t.text) + "</div>"; }).join("") +
        (p.unknowns.length ? '<div class="issue unknown">Hardware data unverified or partial for: ' + esc(p.unknowns.join(", ")) + "</div>" : "") + "</div>";
    }).join("") : '<div class="muted">No products selected.</div>') + "</div>";

    h += '<div class="panel"><h3>Per host</h3>' + (hw.hosts.length ? hw.hosts.map(function (r) {
      var s = r.server, need = ["cpu", "ramGB", "diskGB"].map(function (m) { return r.req[m].min + (r.req[m].unknown.length ? "+?" : ""); });
      return '<div class="hw-host ' + r.worst + '"><b>' + esc(s.name) + "</b> " + (r.isNew ? '<span class="pill none">to provision</span>' : '<span class="muted">(' + esc([s.cpu + " cores", s.ramGB + " GB", s.diskGB + " GB", s.os].join(" · ")) + ")</span>") +
        '<div class="muted" style="font-size:12px;margin:3px 0">Runs: ' + esc(r.comps.map(function (x) { return x.c.name; }).join("; ")) + "<br>Summed minimum: " + need[0] + " cores / " + need[1] + " GB RAM / " + need[2] + " GB disk</div>" +
        (r.issues.length ? r.issues.map(function (i) { return '<div class="issue ' + i.level + '">' + esc(i.text) + "</div>"; }).join("") : '<div class="issue info">All documented prerequisites fit this host.</div>') + "</div>";
    }).join("") : '<div class="muted">Nothing placed on a host yet.</div>') + (hw.unplaced.length ? '<div class="issue below-rec">Not placed: ' + esc(hw.unplaced.map(function (x) { return x.c.name; }).join(", ")) + "</div>" : "") + "</div></div>";

    h += '<div class="panel"><h3>Endpoint agents (checked per device, not against servers)</h3><table class="t"><thead><tr><th>Agent</th><th>Product</th><th>Documented prerequisites</th></tr></thead><tbody>' +
      (hw.agents.length ? hw.agents.map(function (x) { return "<tr><td>" + esc(x.c.name) + "</td><td>" + esc(x.p.name) + "</td><td>" + (x.c.hw ? esc(hwText(x.c.hw)) + " " + badge(x.c.hw.status) + srcLinks(x.c.hw.sources) + '<div class="muted" style="font-size:12px">' + esc(x.c.hw.note || "") + "</div>" : '<span class="muted">Not researched.</span> ' + badge("UNVERIFIED")) + "</td></tr>"; }).join("")
        : '<tr><td colspan="3" class="muted">No endpoint agents selected.</td></tr>') + "</tbody></table></div>";
    var el = $("tab-hardware");
    el.innerHTML = h;
    el.onchange = function (e) {
      var t = e.target;
      if (!t.hasAttribute("data-place")) return;
      if (t.value) state.proposed.placement[t.getAttribute("data-place")] = t.value; else delete state.proposed.placement[t.getAttribute("data-place")];
      save(); renderHardware();
    };
  }

  // ---------------- 5. Attack simulation ----------------
  var anim = { timers: [], scenario: null };
  function stopAnim() { anim.timers.forEach(clearTimeout); anim.timers = []; }
  function outcomeLabel(o) { return { blocked: "Blocked", detected: "Detected", partial: "Partial", missed: "Missed", "not-reached": "Not reached" }[o]; }
  function stepHtml(r, i) {
    var p = r.provider, by = "";
    if (p) by = "by " + esc(p.label) + (p.product ? " (" + esc(p.product) + ")" : "") + " " + (p.assumed ? badge("ASSUMED") : badge(p.status) + srcLinks(p.sources)) + '<span class="by">' + esc(p.note) + "</span>";
    else if (r.outcome === "missed") by = '<span class="by">' + esc(r.note) + "</span> " + badge("UNVERIFIED") + '<span class="by">A "missed" step is a modelling judgement: no control in this lane is documented or assumed to address it.</span>';
    else if (r.outcome === "not-reached") by = '<span class="by">The attack was already stopped earlier.</span>';
    if (r.bypassNote && p) by += '<span class="by">Note: ' + esc(r.bypassNote) + "</span>";
    return '<li data-i="' + i + '" class="' + r.outcome + '"><span class="oc">' + outcomeLabel(r.outcome) + "</span><b>" + (i + 1) + ". " + esc(r.step.label) + "</b>" + (by ? "<br>" + by : "") + "</li>";
  }
  function renderAttack() {
    var scs = CAT.scenarios, cur = anim.scenario || scs[0].id;
    $("tab-attack").innerHTML = '<div class="panel"><h3>Attack test cases</h3><p class="hint">Pick a scenario and press Play. A pulsing signal traces the attack path on both the block and deployment diagrams, in both lanes. Each step shows which control acted and its verification badge. These are <b>models built from documentation, not measurements</b>.</p>' +
      '<div class="scen">' + scs.map(function (s) { return '<button data-scen="' + s.id + '"' + (s.id === cur ? ' class="active"' : "") + ">" + esc(s.name) + "</button>"; }).join("") + "</div>" +
      '<p class="hint" id="scenSummary" style="margin-top:10px"></p><div class="row"><button class="primary" id="play">▶ Play</button><button class="ghost" id="resetAnim">Reset</button>' +
      '<label class="row" style="gap:6px"><input type="checkbox" id="incUnv"' + (state.includeUnverified ? " checked" : "") + '> Also count capabilities marked UNVERIFIED (off by default, the conservative option)</label></div>' + '<div style="margin-top:10px">' + legend() + "</div>" + layoutToggle() + "</div>" +
      '<div class="attack-monitor" id="attackMonitor" aria-live="polite"></div><div class="' + lanesClass("attack") + '">' + laneHtml("current", '<ol class="steps" id="current-steps"></ol><div id="current-verdict"></div>') + laneHtml("proposed", '<ol class="steps" id="proposed-steps"></ol><div id="proposed-verdict"></div>') + "</div>";
    anim.scenario = cur;
    prepare(false);
    bindLayout("attack");
    $("tab-attack").onclick = function (e) {
      var b = e.target.closest("[data-scen]");
      if (b) { stopAnim(); anim.scenario = b.getAttribute("data-scen"); renderAttack(); return; }
      if (e.target.id === "play") prepare(true);
      if (e.target.id === "resetAnim") prepare(false);
    };
    $("incUnv").onchange = function (e) { state.includeUnverified = e.target.checked; save(); prepare(false); };
  }
  function prepare(play) {
    stopAnim();
    var sc = CAT.scenarios.filter(function (s) { return s.id === anim.scenario; })[0];
    $("scenSummary").textContent = sc.summary;
    var ctl = drawLanes();
    var ev = { current: M.evaluate(state, CAT, "current", sc), proposed: M.evaluate(state, CAT, "proposed", sc) };
    ["current", "proposed"].forEach(function (lane) {
      $(lane + "-steps").innerHTML = ev[lane].results.map(stepHtml).join("");
      $(lane + "-verdict").innerHTML = "";
    });
    function stage(index) {
      $("attackMonitor").innerHTML = '<div class="attack-progress" aria-hidden="true">' + sc.steps.map(function (_, i) {
        return '<i class="' + (i <= index ? "lit" : "") + '"></i>';
      }).join("") + '</div><strong>' + (index < 0 ? "Ready to replay" : "Step " + (index + 1) + " / " + sc.steps.length + " · " + esc(sc.steps[index].label)) + '</strong>' +
        (index < 0 ? "" : ["current", "proposed"].map(function (lane) {
          var result = ev[lane].results[index];
          return '<span class="attack-readout ' + result.outcome + '">' + lane + ' · ' + outcomeLabel(result.outcome) + '</span>';
        }).join(""));
    }
    stage(-1);
    function showVerdicts() {
      ["current", "proposed"].forEach(function (lane) {
        var v = ev[lane].verdict;
        $(lane + "-verdict").innerHTML = '<div class="verdict ' + v.kind + '">Verdict (modelled): ' + esc(v.text) + (lane === "proposed" ? '<span class="cmp">' + esc(M.compare(ev.current, ev.proposed)) + "</span>" : "") + "</div>";
      });
    }
    if (!play) {
      document.querySelectorAll(".steps li").forEach(function (li) { li.classList.add("shown"); });
      return;
    }
    var startZone = sc.steps[0].zone === "endpoint" ? "endpoints" : "internet", STEP_MS = 1700;
    ["current", "proposed"].forEach(function (lane) { ["block", "deploy"].forEach(function (k) { ctl[lane][k].moveTo(ctl[lane][k].where(startZone)); }); });
    sc.steps.forEach(function (step, i) {
      anim.timers.push(setTimeout(function () {
        stage(i);
        ["current", "proposed"].forEach(function (lane) {
          var r = ev[lane].results[i], id = r.provider ? r.provider.nodeId : null;
          ["block", "deploy"].forEach(function (k) {
            var c = ctl[lane][k];
            if (r.outcome !== "not-reached") {
              c.el.dataset.outcome = r.outcome;
              c.moveTo(c.where(id, step.zone));
            }
            anim.timers.push(setTimeout(function () {
              if (id) c.mark(id, r.outcome); else if (r.outcome === "missed") c.markZone(step.zone in { perimeter: 1, endpoint: 1, internal: 1, cloud: 1, dmz: 1 } ? step.zone : "perimeter", "missed");
            }, 750));
          });
          var li = document.querySelector("#" + lane + '-steps li[data-i="' + i + '"]');
          if (li) li.classList.add("shown");
        });
        if (i === sc.steps.length - 1) anim.timers.push(setTimeout(showVerdicts, 900));
      }, 400 + i * STEP_MS));
    });
  }

  // ---------------- 6. Traffic paths: hairpins, measures, bypasses, pinning ----------------
  var pathAnim = { timers: [], flow: null };
  function stopPathAnim() { pathAnim.timers.forEach(clearTimeout); pathAnim.timers = []; }
  function fact2(f) { return f ? esc(f.text) + " " + badge(f.status) + srcLinks(f.sources) + (f.note ? '<span class="why">' + esc(f.note) + "</span>" : "") : ""; }
  function pathStrip(f) {
    if (!f) return '<div class="muted">Not applicable in this lane.</div>';
    if (f.unreachable) return '<div class="muted">' + esc(f.unreachable) + "</div>";
    var hpDone = false;
    return '<div class="path">' + f.path.map(function (n, i) {
      var hp = !hpDone && f.hairpin && f.hairpin.at === n.id && (n.turn || n.kind === "pop");
      if (hp) hpDone = true;
      var tip = [n.label, n.inspect ? "TLS inspection by " + n.inspect.by + " [" + n.inspect.status + "]: " + n.inspect.note : "", n.note || ""].filter(Boolean).join(" | ");
      return (i ? '<span class="arrow" aria-hidden="true">→</span>' : "") + '<span class="hop k-' + n.kind + (n.inspect ? " tls" : "") + (hp ? " hairpin" : "") + '" title="' + esc(tip) + '">' +
        esc(n.label) + (n.inspect ? ' <i class="tlsmark">TLS</i>' : "") + (hp ? ' <i class="hpmark">↩ hairpin</i>' : "") + "</span>";
    }).join("") + "</div>";
  }
  function metrics(f) {
    if (!f || f.unreachable) return "";
    return '<div class="metrics"><span><b>' + f.hops + "</b> hops</span><span>≈ <b>" + f.latency + "</b> ms</span><span><b>" + f.inspections + "</b> TLS inspection point" + (f.inspections === 1 ? "" : "s") + "</span>" +
      (f.hairpin ? '<span class="hp-flag">Hairpin</span>' : '<span class="ok-flag">No hairpin</span>') + "</div>" +
      (f.hairpin ? '<div class="why">↩ ' + esc(f.hairpin.reason) + "</div>" : "") + f.notes.map(function (t) { return '<div class="why">' + esc(t) + "</div>"; }).join("");
  }
  function delta(c, p) {
    if (!c || !p || c.unreachable || p.unreachable) return "";
    var out = [], d = Math.round((p.latency - c.latency) * 10) / 10;
    if (c.hairpin && !p.hairpin) out.push('<span class="ok-flag">Hairpin removed</span>');
    if (!c.hairpin && p.hairpin) out.push('<span class="hp-flag">Hairpin introduced</span>');
    if (c.hairpin && p.hairpin) out.push('<span class="hp-flag">Hairpin remains</span>');
    out.push("Latency " + (d > 0 ? "+" : "") + d + " ms");
    out.push("Hops " + (p.hops - c.hops >= 0 ? "+" : "") + (p.hops - c.hops));
    out.push("TLS points " + (p.inspections - c.inspections >= 0 ? "+" : "") + (p.inspections - c.inspections));
    return '<div class="delta">Change (proposed vs current): ' + out.join(" · ") + "</div>";
  }
  function renderPaths() {
    stopPathAnim();
    var N = CAT.network, T = { current: M.trafficAnalysis(state, CAT, "current"), proposed: M.trafficAnalysis(state, CAT, "proposed") };
    var P = T.current.params, ids = [];
    ["current", "proposed"].forEach(function (l) { T[l].flows.forEach(function (f) { if (ids.indexOf(f.id) < 0) ids.push(f.id); }); });
    function fl(l, id) { return T[l].flows.filter(function (f) { return f.id === id; })[0]; }
    if (!pathAnim.flow || ids.indexOf(pathAnim.flow) < 0) pathAnim.flow = ids[0];

    var h = '<div class="panel"><h3>Traffic paths, hairpins, bypasses and certificate pinning</h3><p class="hint">SecSim builds the path each typical flow takes in both lanes, from your inputs and documented product behaviour. Paths, hops and latency are a <b>model</b> ' + badge("MODEL") + ', not a measurement.</p>' +
      '<div class="fact"><b>Hairpin:</b> ' + fact2(N.concepts.hairpin) + "</div>" +
      '<div class="fact"><b>Why it matters:</b> ' + fact2(N.concepts.localEgress) + "</div>" +
      '<div class="grid3"><div class="measure"><b>Hops</b><p>Network and security elements between the user and the destination: switches, firewalls, routers, cloud PoPs, connectors. The Internet counts as one hop because the ISP routers inside it are unknown.</p></div>' +
      '<div class="measure"><b>Latency (≈ ms)</b><p>The sum of the assumed segment round-trip times, plus a small cost per device and per TLS inspection. Replace the defaults below with the customer\'s measured RTTs (ping or traceroute).</p></div>' +
      '<div class="measure"><b>TLS inspection points</b> <span class="muted">(third measure)</span><p>How many devices decrypt the traffic. Each one adds latency, needs its CA trusted on endpoints, is a place where certificate-pinned apps break, and is where decryption exclusions (bypasses) must be configured. That is why it is the third measure.</p></div></div></div>';

    // Assumptions
    h += '<div class="panel"><h3>Network assumptions ' + badge("ASSUMED") + '</h3><p class="hint">' + esc(N._note) + ' Changes apply to both lanes. <button class="ghost small" id="netReset">Reset to defaults</button></p><div class="assume">' +
      N.params.map(function (p) {
        var v = P[p.id], ctl;
        if (p.type === "bool") ctl = '<input type="checkbox" data-net="' + p.id + '"' + (v ? " checked" : "") + ">";
        else if (p.type === "select") ctl = '<select data-net="' + p.id + '">' + p.options.map(function (o) { return '<option' + (o === v ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") + "</select>";
        else ctl = '<input type="number" min="0" step="0.5" data-net="' + p.id + '" value="' + esc(v) + '">';
        return '<label class="aitem' + (p.type === "bool" ? " bool" : "") + '" title="' + esc(p.note || "") + '">' + (p.type === "bool" ? ctl + " " + esc(p.label) : esc(p.label) + ctl) + "</label>";
      }).join("") + "</div></div>";

    // Flows
    h += '<div class="panel"><h3>Flows: current vs proposed</h3><p class="hint">Hover any hop for details. <i class="tlsmark">TLS</i> marks a decrypting device. <i class="hpmark">↩ hairpin</i> marks where traffic turns around.</p>' +
      ids.map(function (id) {
        var c = fl("current", id), p = fl("proposed", id), any = c || p;
        return '<div class="flow-card"><div class="flow-h"><b>' + esc(any.label) + '</b><button class="ghost small" data-animflow="' + id + '">▶ Show on diagrams</button></div>' +
          '<div class="flow-lane"><span class="lane-tag current">Current</span>' + pathStrip(c) + metrics(c) + "</div>" +
          '<div class="flow-lane"><span class="lane-tag proposed">Proposed</span>' + pathStrip(p) + metrics(p) + "</div>" + delta(c, p) + "</div>";
      }).join("") + (ids.length ? "" : '<div class="muted">No flows: add servers or switch on remote users in the assumptions.</div>') + "</div>";

    // Bypass matrix
    function bypassTable(l) {
      var B = T[l].bypasses;
      return '<table class="t"><thead><tr><th>What</th><th>Bypasses</th><th>Why</th></tr></thead><tbody>' + (B.length ? B.map(function (b) {
        return "<tr><td>" + esc(b.what) + "</td><td>" + esc(b.bypasses) + "</td><td>" + esc(b.text) + " " + badge(b.status) + srcLinks(b.sources) + (b.note ? '<span class="why">' + esc(b.note) + "</span>" : "") + "</td></tr>";
      }).join("") : '<tr><td colspan="3" class="muted">No bypasses identified.</td></tr>') + "</tbody></table>";
    }
    h += '<div class="panel"><h3>What bypasses what</h3><p class="hint">' + badge("MODEL") + ' rows are SecSim\'s reasoning from your inputs. The others cite vendor documentation. ' + fact2(N.concepts.exclusionEffect) + '</p><div class="grid2"><div><div class="dlabel">Current</div>' + bypassTable("current") +
      '</div><div><div class="dlabel">Proposed</div>' + bypassTable("proposed") + "</div></div></div>";

    // Certificate pinning
    function pinTable(l) {
      var rows = T[l].pinning;
      return '<table class="t"><thead><tr><th>Client (pinning is enforced here)</th><th>Talks to</th><th>Pinning / sensitivity</th><th>Exclusion needed at</th><th>Action</th></tr></thead><tbody>' + rows.map(function (r) {
        var e = r.entry;
        function at(list, who) { return list.length ? "<div><b>" + who + ":</b> " + esc(list.join(", ")) + "</div>" : '<div class="muted">' + who + ": no TLS inspection on this path, so nothing to exclude.</div>"; }
        return "<tr><td>" + esc(e.client) + "</td><td>" + esc(e.server) + "</td><td>" + fact2(e.pins) + "</td><td>" + (state.customer.zones.internal ? at(r.office, "Office path") : "") + (P.remoteUsers ? at(r.remote, "Remote path") : "") + "</td><td>" + fact2(e.action) + "</td></tr>";
      }).join("") + "</tbody></table>";
    }
    h += '<div class="panel"><h3>Certificate pinning: where it is done and where it bites</h3><p class="hint"><b>Pinning is always enforced by the client</b>: the app or agent checks that the server presents the certificate or key it expects. The network cannot change that. A device that decrypts TLS (an inspection point) presents its own certificate, so the pinned client refuses the connection. ' +
      fact2(N.concepts.pinning) + ' SecSim therefore lists, for each pinned or decryption-sensitive client, the inspection points on its path where a decryption exclusion is required.</p>' +
      '<div class="dlabel">Current</div>' + pinTable("current") + '<div class="dlabel" style="margin-top:12px">Proposed</div>' + pinTable("proposed") + "</div>";

    // Diagrams for animation
    h += '<div class="panel"><div class="row"><b>Animate a flow:</b><select id="flowSel">' + ids.map(function (id) { var f = fl("current", id) || fl("proposed", id); return '<option value="' + id + '"' + (id === pathAnim.flow ? " selected" : "") + ">" + esc(f.label) + "</option>"; }).join("") +
      '</select><button class="primary" id="flowPlay">▶ Play</button></div><p class="hint" style="margin-top:8px">The token follows the path on both diagrams. Blue = TLS inspection point, red = hairpin turnaround.</p>' + layoutToggle() + "</div>" +
      '<div class="' + lanesClass("paths") + '">' + laneHtml("current") + laneHtml("proposed") + "</div>";

    var el = $("tab-paths");
    el.innerHTML = h;
    var ctl = drawLanes();
    bindLayout("paths");
    el.onchange = function (e) {
      var t = e.target, k = t.getAttribute("data-net");
      if (k) {
        state.net = state.net || {};
        state.net[k] = t.type === "checkbox" ? t.checked : t.type === "number" ? Number(t.value) : t.value;
        save(); var y = window.scrollY; renderPaths(); window.scrollTo(0, y);
      } else if (t.id === "flowSel") pathAnim.flow = t.value;
    };
    el.onclick = function (e) {
      if (e.target.id === "netReset") { state.net = {}; save(); renderPaths(); return; }
      var b = e.target.closest("[data-animflow]");
      if (b) { pathAnim.flow = b.getAttribute("data-animflow"); $("flowSel").value = pathAnim.flow; play(); $("current-block").scrollIntoView({ behavior: "smooth", block: "start" }); }
      if (e.target.id === "flowPlay") play();
    };
    function play() {
      stopPathAnim();
      ["current", "proposed"].forEach(function (l) {
        var f = fl(l, pathAnim.flow);
        ["block", "deploy"].forEach(function (k) {
          var c = ctl[l][k];
          c.reset();
          if (!f || f.unreachable) return;
          f.path.forEach(function (n, i) {
            pathAnim.timers.push(setTimeout(function () {
              c.moveTo(c.where(n.id, n.zone));
              if (n.inspect) c.mark(n.id, "detected");
              if (f.hairpin && f.hairpin.at === n.id) c.mark(n.id, "missed");
            }, 300 + i * 800));
          });
        });
      });
    }
  }

  // ---------------- Sources & catalog ----------------
  function renderSources() {
    var rows = [], tally = { VERIFIED: 0, PARTIAL: 0, UNVERIFIED: 0 };
    function add(where, f, text) { if (!f || !f.status) return; tally[f.status]++; if (f.status !== "VERIFIED") rows.push({ where: where, f: f, text: text }); }
    CAT.products.forEach(function (p) {
      add(p.name, p.description, "Description"); add(p.name, p.deploymentModes, "Deployment modes");
      p.components.forEach(function (c) { add(p.name + " → " + c.name, c.role, "Role"); add(p.name + " → " + c.name, c.hw, "Hardware"); add(p.name + " → " + c.name, c.colocate, "Co-location"); });
      (p.ports || []).forEach(function (x) { add(p.name, x, "Port " + x.port); });
      (p.capabilities || []).forEach(function (x) { add(p.name, x, "Capability " + x.cap); });
    });
    var NW = CAT.network;
    if (NW) {
      Object.keys(NW.concepts).forEach(function (k) { add("Traffic paths", NW.concepts[k], "Concept: " + k); });
      Object.keys(NW.inspection).forEach(function (k) { add("Traffic paths", NW.inspection[k], "TLS inspection: " + k); });
      NW.tlsSensitive.forEach(function (e) { add("Pinning: " + e.client, e.pins, "Pinning statement"); add("Pinning: " + e.client, e.action, "Recommended action"); });
      Object.keys(NW.bypass).forEach(function (k) { if (NW.bypass[k].status !== "MODEL") add("Bypass", NW.bypass[k], k); });
    }
    var h = '<div class="panel"><h3>Verification summary</h3><p class="hint">' + esc(CAT.meta.disclaimer) + " Catalog updated " + esc(CAT.meta.updated) + '. To correct or add a fact, edit <code>data/catalog.json</code>, then run <code>node tools/build-data.mjs</code>.</p><div class="row">' +
      badge("VERIFIED") + " " + tally.VERIFIED + " &nbsp; " + badge("PARTIAL") + " " + tally.PARTIAL + " &nbsp; " + badge("UNVERIFIED") + " " + tally.UNVERIFIED + "</div></div>";
    h += '<div class="panel"><h3>Facts that are not fully verified</h3><table class="t"><thead><tr><th>Where</th><th>Fact</th><th>Status</th><th>What is missing</th></tr></thead><tbody>' +
      rows.map(function (r) { return "<tr><td>" + esc(r.where) + "</td><td>" + esc(r.text) + "</td><td>" + badge(r.f.status) + srcLinks(r.f.sources) + "</td><td>" + esc(r.f.note || "") + "</td></tr>"; }).join("") + "</tbody></table></div>";
    h += '<div class="panel"><h3>Generic categories for current tools (assumed, not facts)</h3><p class="hint">' + esc(CAT.genericControls._note) + '</p><table class="t"><thead><tr><th>Category</th><th>Assumed capabilities</th></tr></thead><tbody>' +
      Object.keys(CAT.genericControls).filter(function (k) { return k[0] !== "_"; }).map(function (k) { var g = CAT.genericControls[k];
        return "<tr><td>" + esc(g.label) + "</td><td>" + (g.caps.length ? g.caps.map(function (c) { return esc(c.cap + " → " + c.outcome + ": " + c.note); }).join("<br>") : esc(g.risk || "None")) + "</td></tr>"; }).join("") + "</tbody></table></div>";
    h += '<div class="panel"><h3>Sources</h3><table class="t"><thead><tr><th>ID</th><th>Title</th><th>Accessed</th></tr></thead><tbody>' +
      Object.keys(CAT.sources).map(function (k) { var s = CAT.sources[k]; return "<tr><td><code>" + esc(k) + '</code></td><td>' + (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + "</a>" : esc(s.title) + ' <span class="muted">(document, no web link)</span>') + "</td><td>" + esc(s.accessed) + "</td></tr>"; }).join("") + "</tbody></table></div>";
    $("tab-sources").innerHTML = h;
  }

  show(remembered());
})();
