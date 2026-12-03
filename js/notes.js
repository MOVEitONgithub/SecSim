// SecSim notes: learning notes on the Projects page.
// Sample notes ship in data/notes.json (bundled). Your new notes and edits are stored in this
// browser under secsim_notes_v1 as { id: note | null }; null hides a deleted sample note.
(function () {
  "use strict";
  var KEY = "secsim_notes_v1";
  var DATA = window.SECSIM_DATA || {}, SAMPLES = (DATA.notes && DATA.notes.notes) || [], SOURCES = (DATA.catalog && DATA.catalog.sources) || {};
  var markdown = window.markdownit && new window.markdownit({ html: false });
  if (markdown) {
    markdown.renderer.rules.link_open = function (tokens, i, options, env, renderer) {
      tokens[i].attrSet("target", "_blank");
      tokens[i].attrSet("rel", "noopener noreferrer");
      return renderer.renderToken(tokens, i, options);
    };
    var renderImage = markdown.renderer.rules.image;
    markdown.renderer.rules.image = function (tokens, i, options, env, renderer) {
      tokens[i].attrSet("loading", "lazy");
      tokens[i].attrSet("referrerpolicy", "no-referrer");
      return renderImage(tokens, i, options, env, renderer);
    };
  }

  function load() { try { var s = JSON.parse(localStorage.getItem(KEY)); return s && typeof s === "object" && !Array.isArray(s) ? s : {}; } catch (_) { return {}; } }
  function store(next) { localStorage.setItem(KEY, JSON.stringify(next)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function all() {
    var saved = load(), out = [];
    Object.keys(saved).forEach(function (id) { var n = saved[id]; if (n && !SAMPLES.some(function (s) { return s.id === id; })) out.push(n); });
    out.sort(function (a, b) { return (b.updated || "").localeCompare(a.updated || ""); });
    SAMPLES.forEach(function (s) {
      if (saved[s.id] === null) return;
      out.push(saved[s.id] ? Object.assign({ sample: true, edited: true }, saved[s.id]) : Object.assign({ sample: true }, s));
    });
    return out;
  }
  function byId(id) { return all().filter(function (n) { return n.id === id; })[0]; }
  
  // ---------- Cards (same format as project cards, with a book icon) ----------
  var BOOK = '<svg class="card-icon" viewBox="0 0 32 24" width="32" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M16 5c-3-2-7-2.5-12-2v17c5-.5 9 0 12 2 3-2 7-2.5 12-2V3c-5-.5-9 0-12 2z"/><path d="M16 5v17"/></svg>';
  // Returns [{t: creation time, html}] so the page can order notes and projects together.
  function cards(projectList) {
    var names = {};
    (projectList || host().projects()).forEach(function (p) { names[p.id] = p.name; });
    return all().map(function (n) {
      var sub = "Note" + (n.project && names[n.project] ? " · " + names[n.project] : "");
      // Older notes without a stored date show their last-edited time; a cleared date ("") shows nothing.
      var shown = n.created === undefined ? n.updated : n.created;
      var linked = n.project && names[n.project] ? names[n.project] : "";
      return { type: "note", text: [n.title, n.body, (n.tags || []).join(" "), linked, n.createdBy || (n.sample ? "SecSim (sample)" : host().user())].filter(Boolean).join(" ").toLowerCase(),
        t: n.created || n.sortAt || n.updated || new Date(0).toISOString(), html: '<div class="project-tile note-tile"><button class="project-card" type="button" data-note="' + esc(n.id) + '">' + BOOK +
        "<strong>" + esc(n.title || "Untitled note") + "</strong><span>" + esc(sub) + "</span>" + host().byLine(n.createdBy || (n.sample ? "SecSim (sample)" : host().user()), shown) + "</button>" +
        '<button class="ghost project-delete" type="button" data-note-delete="' + esc(n.id) + '" aria-label="Delete note ' + esc(n.title) + '">' +
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/></svg></button></div>' };
    });
  }
  function host() { return window.SecSimNotesHost || { resetFilter: function () {}, byLine: function () { return ""; }, user: function () { return ""; }, refresh: function () {}, projects: function () { return []; }, openProject: function () {}, notify: function () {} }; }
  function render() { host().refresh(); }

  // ---------- Editor dialog ----------
  var dlg = document.createElement("dialog");
  dlg.className = "app-dialog note-dialog";
  dlg.setAttribute("aria-labelledby", "noteDialogTitle");
  dlg.innerHTML = '<h2 id="noteDialogTitle">Note</h2><form id="noteForm" class="note-form">' +
    '<label>Title<input id="noteTitle" required maxlength="140"></label>' +
    '<div class="grid2"><label>Linked project<span class="note-link-row"><select id="noteProject"></select><button class="ghost small" type="button" id="noteOpenProject">Open project</button></span></label><label>Tags (comma separated)<input id="noteTags" maxlength="200"></label></div>' +
    '<div class="grid2"><label>Owner (created by)<input id="noteOwner" maxlength="80" placeholder="Who owns this note"></label>' +
    '<label>Created on<span class="note-link-row"><input type="date" id="noteDate"><button class="ghost small" type="button" id="noteClearDate" title="Hide the creation date on the note card">Clear date</button></span>' +
    '<span class="muted" id="noteDateHint" style="font-size:12px" hidden>No date: the card shows only the owner. Pick a date to show one again.</span></label></div>' +
    '<label class="note-format">Format<select id="noteFormat"><option value="plain">Plain text</option><option value="markdown">Markdown</option></select></label>' +
    '<div class="note-content"><label for="noteBody" class="note-editor">Note<textarea id="noteBody" rows="12"></textarea></label>' +
    '<section id="notePreview" aria-labelledby="notePreviewTitle" hidden><h3 id="notePreviewTitle">Markdown preview</h3><div class="markdown-preview" id="noteRendered"></div></section></div>' +
    '<div class="note-sources" id="noteSources"></div>' +
    '<p class="dialog-error" id="noteError" role="alert" hidden></p>' +
    '<div class="dialog-actions note-actions"><button class="danger-button" type="button" id="noteDelete">Delete note</button><span class="spacer"></span>' +
    '<button class="ghost" type="button" id="noteCancel">Cancel</button><button class="primary" type="submit">Save note</button></div>' +
    '<div class="note-confirm" id="noteConfirm" hidden><p><b>Delete this note?</b> This cannot be undone.</p><div class="dialog-actions">' +
    '<button class="ghost" type="button" id="noteConfirmNo">Keep it</button><button class="danger-button" type="button" id="noteConfirmYes">Delete note</button></div></div></form>';
  document.body.appendChild(dlg);
  function $(id) { return document.getElementById(id); }
  var editing = null, shownCreated = "", orderKey = "";
  function renderPreview() {
    if ($("notePreview").hidden) return;
    var text = $("noteBody").value;
    var preview = $("noteRendered");
    if (!text.trim()) preview.textContent = "Your Markdown preview will appear here.";
    else if (markdown) preview.innerHTML = markdown.render(text);
    else preview.textContent = text;
  }
  function syncFormat() {
    var enabled = $("noteFormat").value === "markdown";
    $("notePreview").hidden = !enabled;
    dlg.classList.toggle("note-with-preview", enabled);
    renderPreview();
  }
  $("noteFormat").addEventListener("change", syncFormat);
  $("noteBody").addEventListener("input", renderPreview);

  // The date field shows local calendar days. Changing the day keeps the time of day, so notes made
  // on the same day keep their relative order.
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function dayValue(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function withDay(iso, day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day), old = new Date(iso);
    if (!m) return null;
    if (isNaN(old)) old = new Date();
    return new Date(+m[1], +m[2] - 1, +m[3], old.getHours(), old.getMinutes(), old.getSeconds()).toISOString();
  }
  function syncDateUi() {
    var has = !!$("noteDate").value;
    $("noteClearDate").disabled = !has;
    $("noteDateHint").hidden = has;
  }

  // Clear-date confirmation (a pop-up on top of the editor).
  var clearDlg = document.createElement("dialog");
  clearDlg.className = "app-dialog";
  clearDlg.setAttribute("aria-labelledby", "noteClearTitle");
  clearDlg.innerHTML = '<h2 id="noteClearTitle">Clear the creation date?</h2><p>The date will no longer show on this note\'s card once you save the note. You can pick a date again at any time. The card keeps its place in the list.</p>' +
    '<div class="dialog-actions"><button class="ghost" type="button" id="noteClearNo" autofocus>Cancel</button><button class="danger-button" type="button" id="noteClearYes">Clear date</button></div>';
  document.body.appendChild(clearDlg);

  function open(id) {
    var n = id ? byId(id) : null;
    editing = n ? n.id : null;
    $("noteDialogTitle").textContent = n ? "Edit note" : "New note";
    $("noteTitle").value = n ? n.title : "";
    $("noteTags").value = n ? (n.tags || []).join(", ") : "";
    $("noteBody").value = n ? n.body : "";
    $("noteFormat").value = n && n.format === "markdown" ? "markdown" : "plain";
    syncFormat();
    $("noteProject").innerHTML = '<option value="">(none)</option>' + host().projects().map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (n && n.project === p.id ? " selected" : "") + ">" + esc(p.name) + "</option>";
    }).join("");
    var srcs = (n && n.sources) || [];
    $("noteSources").innerHTML = srcs.length ? "Sources: " + srcs.map(function (s, i) { var x = SOURCES[s]; if (!x) return ""; return x.url ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(x.title + " (accessed " + x.accessed + ")") + '">[' + (i + 1) + "] " + esc(x.title) + "</a>" : "<span>[" + (i + 1) + "] " + esc(x.title) + " (document)</span>"; }).join(" ") : "";
    // Owner and creation date. A new note starts as you, today; both can be changed before saving.
    var now = new Date().toISOString();
    shownCreated = n ? (n.created === undefined ? n.updated || "" : n.created) : now;
    orderKey = n ? (n.created || n.sortAt || n.updated || now) : now;
    $("noteOwner").value = n ? (n.createdBy || (n.sample ? "SecSim (sample)" : host().user())) : host().user();
    $("noteDate").value = dayValue(shownCreated);
    syncDateUi();
    $("noteDelete").hidden = !n;
    $("noteOpenProject").disabled = !$("noteProject").value;
    $("noteConfirm").hidden = true; $("noteError").hidden = true;
    dlg.showModal();
    $("noteTitle").focus();
  }
  function fail(msg) { $("noteError").textContent = msg; $("noteError").hidden = false; }
  $("noteForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var title = $("noteTitle").value.trim();
    if (!title) return fail("Please give the note a title.");
    var saved = load(), base = editing ? byId(editing) : null;
    var id = editing || "note-" + Date.now().toString(36);
    var now = new Date().toISOString();
    var note = { id: id, title: title, body: $("noteBody").value, format: $("noteFormat").value, project: $("noteProject").value || null,
      tags: $("noteTags").value.split(",").map(function (t) { return t.trim(); }).filter(Boolean),
      sources: base && base.sources ? base.sources : [], updated: now,
      createdBy: $("noteOwner").value.trim() || host().user() };
    // Creation date: unchanged day keeps the exact stored time; a new day keeps the time of day;
    // an empty field means "cleared": no date on the card, with the old time kept only as a hidden sort key.
    var day = $("noteDate").value;
    if (!day) { note.created = ""; note.sortAt = orderKey || now; }
    else if (shownCreated && dayValue(shownCreated) === day) note.created = shownCreated;
    else note.created = withDay(orderKey || now, day) || now;
    saved[id] = note;
    try { store(saved); } catch (_) { return fail("Could not save the note in this browser."); }
    if (!base) host().resetFilter();   // a new note must not be hidden by an old search
    dlg.close(); render();
    host().notify(base ? "Note saved" : "Note created", title);
  });
  $("noteCancel").addEventListener("click", function () { dlg.close(); });
  $("noteDate").addEventListener("change", syncDateUi);
  $("noteClearDate").addEventListener("click", function () { clearDlg.showModal(); });
  $("noteClearNo").addEventListener("click", function () { clearDlg.close(); });
  $("noteClearYes").addEventListener("click", function () { $("noteDate").value = ""; syncDateUi(); clearDlg.close(); $("noteDate").focus(); });
  $("noteOpenProject").addEventListener("click", function () { var id = $("noteProject").value; if (!id) return; dlg.close(); host().openProject(id); });
  $("noteProject").addEventListener("change", function () { $("noteOpenProject").disabled = !$("noteProject").value; });
  $("noteDelete").addEventListener("click", function () { $("noteConfirm").hidden = false; $("noteConfirmYes").focus(); });
  $("noteConfirmNo").addEventListener("click", function () { $("noteConfirm").hidden = true; });
  $("noteConfirmYes").addEventListener("click", function () {
    if (!remove(editing)) return fail("Could not delete the note in this browser.");
    dlg.close(); render();
    host().notify("Note deleted");
  });
  function remove(id) {
    var saved = load();
    if (SAMPLES.some(function (s) { return s.id === id; })) saved[id] = null; else delete saved[id];
    try { store(saved); } catch (_) { return false; }
    return true;
  }

  // Trash button on a card: same confirmation, without opening the editor.
  var confirmDlg = document.createElement("dialog");
  confirmDlg.className = "app-dialog";
  confirmDlg.setAttribute("aria-labelledby", "noteDelTitle");
  confirmDlg.innerHTML = '<h2 id="noteDelTitle">Delete note?</h2><p>Delete <strong id="noteDelName"></strong>? This cannot be undone.</p>' +
    '<p class="dialog-error" id="noteDelError" role="alert" hidden></p><div class="dialog-actions">' +
    '<button class="ghost" type="button" id="noteDelNo" autofocus>Cancel</button><button class="danger-button" type="button" id="noteDelYes">Delete note</button></div>';
  document.body.appendChild(confirmDlg);
  $("noteDelNo").addEventListener("click", function () { confirmDlg.close(); });
  $("noteDelYes").addEventListener("click", function () {
    if (!remove(confirmDlg.dataset.target)) {
      $("noteDelError").textContent = "Could not delete the note in this browser.";
      $("noteDelError").hidden = false;
      return;
    }
    confirmDlg.close(); render();
    host().notify("Note deleted");
  });

  document.addEventListener("click", function (e) {
    var t = e.target;
    var del = t.closest && t.closest("[data-note-delete]");
    if (del) {
      var n = byId(del.getAttribute("data-note-delete"));
      confirmDlg.dataset.target = n.id;
      $("noteDelName").textContent = n.title;
      $("noteDelError").hidden = true;
      confirmDlg.showModal();
      return;
    }
    var c = t.closest && t.closest("[data-note]");
    if (c) { open(c.getAttribute("data-note")); return; }
    if (t.closest && t.closest("[data-note-new]")) open(null);
  });

  window.SecSimNotes = { cards: cards, open: open, list: all };
})();
