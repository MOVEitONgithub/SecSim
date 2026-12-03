// SecSim notes: learning notes on the Projects page.
// Sample notes ship in data/notes.json (bundled). Your new notes and edits are stored in this
// browser under secsim_notes_v1 as { id: note | null }; null hides a deleted sample note.
(function () {
  "use strict";
  var KEY = "secsim_notes_v1";
  var DATA = window.SECSIM_DATA || {}, SAMPLES = (DATA.notes && DATA.notes.notes) || [], SOURCES = (DATA.catalog && DATA.catalog.sources) || {};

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
      return { t: n.created || n.updated || new Date(0).toISOString(), html: '<div class="project-tile note-tile"><button class="project-card" type="button" data-note="' + esc(n.id) + '">' + BOOK +
        "<strong>" + esc(n.title || "Untitled note") + "</strong><span>" + esc(sub) + "</span>" + host().byLine(n.createdBy || (n.sample ? "SecSim (sample)" : host().user()), n.created || n.updated) + "</button>" +
        '<button class="ghost project-delete" type="button" data-note-delete="' + esc(n.id) + '" aria-label="Delete note ' + esc(n.title) + '">' +
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/></svg></button></div>' };
    });
  }
  function host() { return window.SecSimNotesHost || { byLine: function () { return ""; }, user: function () { return ""; }, refresh: function () {}, projects: function () { return []; }, openProject: function () {}, notify: function () {} }; }
  function render() { host().refresh(); }

  // ---------- Editor dialog ----------
  var dlg = document.createElement("dialog");
  dlg.className = "app-dialog note-dialog";
  dlg.setAttribute("aria-labelledby", "noteDialogTitle");
  dlg.innerHTML = '<h2 id="noteDialogTitle">Note</h2><form id="noteForm" class="note-form">' +
    '<label>Title<input id="noteTitle" required maxlength="140"></label>' +
    '<div class="grid2"><label>Linked project<span class="note-link-row"><select id="noteProject"></select><button class="ghost small" type="button" id="noteOpenProject">Open project</button></span></label><label>Tags (comma separated)<input id="noteTags" maxlength="200"></label></div>' +
    '<label>Note<textarea id="noteBody" rows="12"></textarea></label><div class="note-sources" id="noteSources"></div>' +
    '<p class="dialog-error" id="noteError" role="alert" hidden></p>' +
    '<div class="dialog-actions note-actions"><button class="danger-button" type="button" id="noteDelete">Delete note</button><span class="spacer"></span>' +
    '<button class="ghost" type="button" id="noteCancel">Cancel</button><button class="primary" type="submit">Save note</button></div>' +
    '<div class="note-confirm" id="noteConfirm" hidden><p><b>Delete this note?</b> This cannot be undone.</p><div class="dialog-actions">' +
    '<button class="ghost" type="button" id="noteConfirmNo">Keep it</button><button class="danger-button" type="button" id="noteConfirmYes">Delete note</button></div></div></form>';
  document.body.appendChild(dlg);
  function $(id) { return document.getElementById(id); }
  var editing = null;

  function open(id) {
    var n = id ? byId(id) : null;
    editing = n ? n.id : null;
    $("noteDialogTitle").textContent = n ? "Edit note" : "New note";
    $("noteTitle").value = n ? n.title : "";
    $("noteTags").value = n ? (n.tags || []).join(", ") : "";
    $("noteBody").value = n ? n.body : "";
    $("noteProject").innerHTML = '<option value="">(none)</option>' + host().projects().map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (n && n.project === p.id ? " selected" : "") + ">" + esc(p.name) + "</option>";
    }).join("");
    var srcs = (n && n.sources) || [];
    $("noteSources").innerHTML = srcs.length ? "Sources: " + srcs.map(function (s, i) { var x = SOURCES[s]; return x ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(x.title + " (accessed " + x.accessed + ")") + '">[' + (i + 1) + "] " + esc(x.title) + "</a>" : ""; }).join(" ") : "";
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
    var note = { id: id, title: title, body: $("noteBody").value, project: $("noteProject").value || null,
      tags: $("noteTags").value.split(",").map(function (t) { return t.trim(); }).filter(Boolean),
      sources: base && base.sources ? base.sources : [], updated: now,
      // Creation time and author never change when a note is edited.
      created: base && base.created ? base.created : now, createdBy: base && base.createdBy ? base.createdBy : host().user() };
    saved[id] = note;
    try { store(saved); } catch (_) { return fail("Could not save the note in this browser."); }
    dlg.close(); render();
    host().notify(base ? "Note saved" : "Note created", title);
  });
  $("noteCancel").addEventListener("click", function () { dlg.close(); });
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
