// zh-TW fork: one sticky note on the desktop, after PinNote's note window. The text is edited as formatted text
// (window.StickyEditor, Tiptap) and stored as Markdown. Title and text are sent as they are typed (and flushed if
// the window closes mid-edit); the buttons and menu change this note only.
// the notes share a renderer (src/sticky-host.js): without an opener or a name, one note can't reach another's window
window.opener = null; window.name = "";
const { tr } = window.I18N;
{ const l = window.sticky.i18n(); if (l) window.I18N.setLang(l.lang, l.strings); window.I18N.translateDom(document); }

const COLORS = [["yellow", "Yellow"], ["blue", "Blue"], ["green", "Green"], ["pink", "Pink"], ["purple", "Purple"], ["gray", "Grey"]];
const $ = id => document.getElementById(id);
const titleIn = $("title"), menu = $("menu");
let note = null, ed = null, dirty = null; // dirty: the fields typed but not yet stored
let editingTags = false, savingTags = false, paintedTags = "";

const firstLine = md => window.StickyEditor.firstLine(md);
// what the note says now: the editor's text, unless it is read-only because it couldn't show all of it
const currentText = () => ed && !document.body.classList.contains("readonly") ? ed.markdown() : note?.text || "";
function draw() {
  if (!note) return;
  if (ed && !ed.editor.isFocused && !dirty?.text && note.text !== ed.markdown()) { ed.setMarkdown(note.text); guard(); }
  if (document.activeElement !== titleIn) titleIn.value = note.title;
  // a note without a title shows its first line in the title's place, greyed out
  titleIn.placeholder = firstLine(currentText()) || tr("Title");
  document.body.dataset.color = note.color;
  document.body.classList.toggle("collapsed", note.collapsed);
  document.title = titleIn.value.trim() || firstLine(currentText()) || tr("Sticky note");
  $("top").setAttribute("aria-pressed", note.onTop);
  $("top").title = note.onTop ? tr("Stop keeping on top") : tr("Keep on top");
  $("top").setAttribute("aria-label", $("top").title);
  $("fold").setAttribute("aria-expanded", !note.collapsed);
  $("fold").title = note.collapsed ? tr("Expand") : tr("Collapse");
  $("fold").setAttribute("aria-label", $("fold").title);
  for (const b of $("swatches").children) b.setAttribute("aria-checked", b.dataset.color === note.color);
  if (note.collapsed) { closeMenu(); editingTags = false; }
  drawTags();
}
const showError = r => { $("err").hidden = r.ok; if (!r.ok) $("err").textContent = tr("Not saved ({error})", { error: r.error }); return r.ok; };
async function change(patch) {
  const r = await window.sticky.update(patch);
  if (showError(r)) { note = r.value; draw(); }
  return r.ok;
}
async function typed(field, value) {
  dirty = { ...dirty, [field]: value };
  const sent = dirty;
  if (await change(sent) && dirty === sent) dirty = null;
}

function drawTags(force = false) {
  const tags = note?.tags || [], editing = editingTags && !note?.collapsed;
  $("noteTags").hidden = !!note?.collapsed || (!editing && !tags.length);
  $("tagForm").hidden = !editing;
  const key = JSON.stringify([tags, editing, savingTags]);
  if (!force && paintedTags === key) return;
  paintedTags = key;
  $("tagChips").replaceChildren(...tags.map(tag => {
    const text = `#${tag}`;
    if (!editing) return Object.assign(document.createElement("span"), { textContent: text });
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: `${text} ×`, disabled: savingTags });
    b.setAttribute("aria-label", tr("Remove tag {name}", { name: tag }));
    b.onclick = () => saveTags(tags.filter(value => value !== tag));
    return b;
  }));
  $("tagForm").querySelector("[type=submit]").disabled = savingTags;
}
async function saveTags(tags) {
  if (!note || savingTags) return false;
  savingTags = true;
  drawTags();
  try { return await change({ tags }); }
  finally { savingTags = false; drawTags(); }
}
function showSuggestions(tags) {
  $("tagSuggestions").replaceChildren(...tags.map(tag => new Option(tag)));
}
$("editTags").onclick = () => {
  closeMenu();
  editingTags = true;
  drawTags();
  $("tagInput").focus();
};
function finishTags() {
  editingTags = false;
  $("tagInput").value = "";
  drawTags();
  $("moreBtn").focus();
}
$("tagDone").onclick = finishTags;
$("tagForm").onsubmit = async event => {
  event.preventDefault();
  const input = $("tagInput"), value = input.value;
  const tag = window.NoteTags.normalizeTag(value), tags = note?.tags || [];
  if (!tag) return;
  const next = window.NoteTags.normalizeTags([...tags, tag]);
  if (next.length === tags.length || await saveTags(next)) {
    if (input.value === value) input.value = "";
    if (editingTags) input.focus();
  }
};
$("tagForm").onkeydown = event => {
  if (event.key === "Escape") { event.stopPropagation(); finishTags(); }
};

// ---- the editor ----
// text the editor can't show (it would be dropped on the next save) keeps the note read-only until asked
function guard() {
  const lossy = ed.lossy(note.text);
  ed.setEditable(!lossy);
  document.body.classList.toggle("readonly", lossy);
  $("guard").hidden = !lossy;
}
function startEditor(n) {
  ed = window.StickyEditor.create($("text"), {
    markdown: n.text,
    placeholder: tr("Jot something down"),
    linkTitle: tr("Ctrl+click to open"),
    gripTitles: { row: tr("Drag to move the row (Alt+↑ / Alt+↓)"), col: tr("Drag to move the column (Alt+← / Alt+→)") },
    onChange: md => { typed("text", md); if (!titleIn.value) titleIn.placeholder = firstLine(md) || tr("Title"); },
    onLink: href => window.sticky.link(href),
    onFocusChange: on => document.body.classList.toggle("typing", on),
  });
  ed.onTransaction(drawTools);
  guard();
  drawTools();
}
$("copyRaw").onclick = () => navigator.clipboard.writeText(note?.text || "").then(() => { $("copyRaw").textContent = tr("Copied"); });
$("editAnyway").onclick = () => { ed.setEditable(true); document.body.classList.remove("readonly"); $("guard").hidden = true; ed.focusEnd(); };
// a click on the empty space below the text starts typing at its end
$("text").addEventListener("mousedown", e => { if (e.target === $("text") && ed?.editor.isEditable) { e.preventDefault(); ed.focusEnd(); } });

// ---- the formatting bar, as in PinNote ----
const I = (...d) => d.map(x => x.startsWith("<") ? x : `<path d="${x}"/>`).join("");
const TOOLS = [
  // shown only while the caret is in a table, first in the bar so a narrow note doesn't hide them
  ["rowAdd", "Add row below", I('<rect x="3" y="3" width="18" height="9" rx="2"/>', "M12 15v6", "M9 18h6")],
  ["colAdd", "Add column to the right", I('<rect x="3" y="3" width="9" height="18" rx="2"/>', "M15 12h6", "M18 9v6")],
  ["rowDelete", "Delete row", I('<rect x="3" y="3" width="18" height="9" rx="2"/>', "M9 18h6")],
  ["colDelete", "Delete column", I('<rect x="3" y="3" width="9" height="18" rx="2"/>', "M15 12h6")],
  ["tableDelete", "Delete table", I("M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2")],
  null,
  ["bold", "Bold", I("M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8")],
  ["italic", "Italic", I("M19 4h-9", "M14 20H5", "M15 4 9 20")],
  ["underline", "Underline", I("M6 4v6a6 6 0 0 0 12 0V4", "M4 20h16")],
  ["strike", "Strikethrough", I("M16 4H9a3 3 0 0 0-2.83 4", "M14 12a4 4 0 0 1 0 8H6", "M4 12h16")],
  ["highlight", "Highlight", I("m9 11-6 6v3h9l3-3", "m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4")],
  null,
  ["h1", "Heading 1", I("M4 12h8", "M4 18V6", "M12 18V6", "m17 12 3-2v8")],
  ["h2", "Heading 2", I("M4 12h8", "M4 18V6", "M12 18V6", "M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1")],
  null,
  ["bullet", "Bulleted list", I("M3 12h.01", "M3 18h.01", "M3 6h.01", "M8 12h13", "M8 18h13", "M8 6h13")],
  ["ordered", "Numbered list", I("M10 12h11", "M10 18h11", "M10 6h11", "M4 10h2", "M4 6h1v4", "M6 18H4c0-1 2-2 2-3s-1-1.5-2-1")],
  ["task", "Checklist", I("m3 17 2 2 4-4", "m3 7 2 2 4-4", "M13 6h8", "M13 12h8", "M13 18h8")],
  null,
  ["code", "Code", I("m16 18 6-6-6-6", "m8 6-6 6 6 6")],
  ["codeBlock", "Code block", I("m10 9-3 3 3 3", "m14 15 3-3-3-3", '<rect x="3" y="3" width="18" height="18" rx="2"/>')],
  ["quote", "Quote", I("M17 6H3", "M21 12H8", "M21 18H8", "M3 12v6")],
  ["table", "Insert table", I('<rect x="3" y="3" width="18" height="18" rx="2"/>', "M3 9h18", "M3 15h18", "M12 3v18")],
];
const ACTIVE = { h1: ["heading", { level: 1 }], h2: ["heading", { level: 2 }], bullet: ["bulletList"], ordered: ["orderedList"], task: ["taskList"], quote: ["blockquote"] };
$("toolsScroll").replaceChildren(...TOOLS.map(t => {
  if (!t) return Object.assign(document.createElement("span"), { className: "sep" });
  const [cmd, name, svg] = t, b = Object.assign(document.createElement("button"), { className: "ib", title: tr(name) });
  b.dataset.cmd = cmd; b.setAttribute("aria-label", tr(name)); b.setAttribute("aria-pressed", "false");
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`; // fixed icons from this file, no note text
  b.onclick = () => ed?.run(cmd);
  return b;
}));
$("tools").addEventListener("mousedown", e => e.preventDefault()); // keep the selection while clicking a button

// a narrow note cuts the bar off: arrows show which side has more (PinNote's useHorizontalOverflow).
// Resting on an arrow scrolls, a click moves most of a width, and the mouse wheel scrolls sideways.
{
  const bar = $("tools"), strip = $("toolsScroll");
  let frame = 0, last = 0;
  const update = () => {
    bar.classList.toggle("can-left", strip.scrollLeft > 1); // 1px: scroll positions can be fractional when scaled
    bar.classList.toggle("can-right", strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
  };
  const stop = () => { cancelAnimationFrame(frame); frame = 0; last = 0; };
  const start = dir => {
    stop();
    const step = time => {
      strip.scrollLeft += dir * 240 * ((last ? Math.min(time - last, 50) : 16) / 1000);
      last = time; update();
      if (bar.classList.contains(dir < 0 ? "can-left" : "can-right")) frame = requestAnimationFrame(step); else stop();
    };
    frame = requestAnimationFrame(step);
  };
  const page = dir => strip.scrollBy({ left: dir * Math.max(strip.clientWidth * 0.7, 48), behavior: "smooth" });
  for (const [id, dir] of [["toolsLeft", -1], ["toolsRight", 1]]) {
    const b = $(id);
    b.title = tr(dir < 0 ? "Scroll left" : "Scroll right"); b.setAttribute("aria-label", b.title);
    b.onpointerenter = () => start(dir);
    b.onpointerleave = stop;
    b.onclick = () => page(dir);
  }
  bar.addEventListener("pointerleave", stop);
  strip.addEventListener("scroll", update, { passive: true });
  strip.addEventListener("wheel", e => {
    if (strip.scrollWidth <= strip.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault(); strip.scrollLeft += e.deltaY;
  }, { passive: false });
  new ResizeObserver(update).observe(strip); // the window was resized
  update();
}
function drawTools() {
  if (!ed) return;
  const inTable = ed.isActive("table");
  if (inTable !== $("tools").classList.contains("in-table")) {
    $("tools").classList.toggle("in-table", inTable);
    $("toolsScroll").scrollLeft = 0;
    $("toolsScroll").dispatchEvent(new Event("scroll")); // the arrows: the bar's content changed width
  }
  for (const b of $("toolsScroll").querySelectorAll("button")) {
    const [name, attrs] = ACTIVE[b.dataset.cmd] || [b.dataset.cmd];
    const on = ed.isActive(name, attrs);
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
  }
}

// ---- colour swatches, in PinNote's order ----
$("swatches").replaceChildren(...COLORS.map(([c, name]) => {
  const b = Object.assign(document.createElement("button"), { className: "sw", title: tr(name) });
  b.dataset.color = c; // sticky.css gives every [data-color] its palette, so the swatch wears its own colour
  b.setAttribute("role", "menuitemradio"); b.setAttribute("aria-label", tr(name));
  b.onclick = () => { change({ color: c }); closeMenu(); };
  return b;
}));

window.sticky.get().then(n => {
  if (!n) return;
  note = n; startEditor(n); draw();
  if (!n.text && !n.title && !n.collapsed) titleIn.focus();
});
window.sticky.tagNames().then(showSuggestions);
window.sticky.onTags(showSuggestions);
window.sticky.onData(n => { if (!n) return; note = n; draw(); });
window.sticky.onLang(l => { window.I18N.setLang(l.lang, l.strings); window.I18N.translateDom(document); draw(); drawTags(true); });

titleIn.oninput = () => typed("title", titleIn.value);
titleIn.onkeydown = e => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  if (note?.collapsed) change({ collapsed: false });
  if (ed?.editor.isEditable) ed.focusEnd();
};
window.isletSaveBeforeUpdate = () => {
  if (!dirty) return true;
  const result = window.sticky.flush(dirty);
  if (!showError(result)) return false;
  dirty = null;
  return true;
};
window.addEventListener("beforeunload", () => window.isletSaveBeforeUpdate());
$("err").onclick = () => change({ title: titleIn.value, text: currentText() });

// a note kept on top fades while the pointer is elsewhere and it isn't focused (main sets the opacity)
document.documentElement.addEventListener("pointerenter", () => window.sticky.hover(true));
document.documentElement.addEventListener("pointerleave", () => window.sticky.hover(false));

$("top").onclick = () => note && change({ onTop: !note.onTop });
$("fold").onclick = () => note && change({ collapsed: !note.collapsed });
$("close").onclick = () => window.sticky.action("close");

// Pointer capture keeps the drag on this note while it passes over other windows.
for (const edge of ["n", "ne", "e", "se", "s", "sw", "w", "nw"]) {
  const handle = document.createElement("div");
  handle.dataset.resize = edge;
  $("resizeHandles").append(handle);
}
let arrangement = null;
document.addEventListener("pointerdown", event => {
  if (event.button !== 0 || !note || arrangement) return;
  const handle = event.target.closest("[data-resize]");
  const bar = event.target.closest("#bar");
  if (!handle && (!bar || event.target.closest("button, input, #menu"))) return;
  event.preventDefault();
  const target = handle || bar;
  target.setPointerCapture(event.pointerId);
  arrangement = { pointer: event.pointerId, frame: 0, alt: event.altKey, moved: false };
  document.body.classList.add("arranging");
  window.sticky.arrange("start", handle ? handle.dataset.resize : "move");
});
document.addEventListener("pointermove", event => {
  if (arrangement?.pointer !== event.pointerId) return;
  arrangement.alt = event.altKey;
  arrangement.moved = true;
  if (arrangement.frame) return;
  arrangement.frame = requestAnimationFrame(() => {
    if (!arrangement) return;
    arrangement.frame = 0;
    window.sticky.arrange("move", arrangement.alt);
  });
});
function finishArrangement(event) {
  if (arrangement?.pointer !== event.pointerId) return;
  cancelAnimationFrame(arrangement.frame);
  if (event.type === "pointerup" && arrangement.moved) window.sticky.arrange("move", event.altKey);
  arrangement = null;
  document.body.classList.remove("arranging");
  window.sticky.arrange("end");
}
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) document.addEventListener(type, finishArrangement);
for (const type of ["keydown", "keyup"]) document.addEventListener(type, event => {
  if (!arrangement?.moved || event.key !== "Alt") return;
  event.preventDefault();
  arrangement.alt = event.altKey;
  window.sticky.arrange("move", event.altKey);
});

// ---- the "more" menu ----
let armed = null;
function disarm() { clearTimeout(armed); armed = null; $("del").classList.remove("armed"); $("del").querySelector("span").textContent = tr("Delete"); }
function openMenu() { menu.hidden = false; menu.parentElement.classList.add("open"); $("moreBtn").setAttribute("aria-expanded", "true"); menu.querySelector(".sw[aria-checked=true], button")?.focus(); }
function closeMenu() { if (menu.hidden) return; menu.hidden = true; menu.parentElement.classList.remove("open"); $("moreBtn").setAttribute("aria-expanded", "false"); disarm(); }
$("moreBtn").onclick = () => menu.hidden ? openMenu() : closeMenu();
$("add").onclick = () => { closeMenu(); window.sticky.action("new"); };
// deleting can't be undone, so it takes a second click within 3 seconds
$("del").onclick = () => {
  if (!armed) {
    $("del").classList.add("armed"); $("del").querySelector("span").textContent = tr("Click again to delete");
    armed = setTimeout(disarm, 3000);
    return;
  }
  disarm(); closeMenu(); window.sticky.action("delete");
};
document.addEventListener("pointerdown", e => { if (!menu.hidden && !e.target.closest(".more")) closeMenu(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { e.preventDefault(); closeMenu(); $("moreBtn").focus(); } });
window.addEventListener("blur", closeMenu);
