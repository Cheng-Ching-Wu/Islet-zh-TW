// zh-TW fork: one sticky note on the desktop. Edits are sent as they are typed (and flushed if the window
// closes mid-edit); the colour, keep-on-top and collapse buttons change this note only.
const { tr } = window.I18N;
{ const l = window.sticky.i18n(); if (l) window.I18N.setLang(l.lang, l.strings); window.I18N.translateDom(document); }

const COLORS = ["yellow", "green", "blue", "pink", "purple", "gray"];
const $ = id => document.getElementById(id);
const ta = $("text");
let note = null, dirty = false;

const firstLine = t => (String(t || "").split(/\r?\n/).map(l => l.trim()).find(Boolean) || "").slice(0, 80);
function draw() {
  if (!note) return;
  if (document.activeElement !== ta) ta.value = note.text;
  document.body.dataset.color = note.color;
  document.body.classList.toggle("collapsed", note.collapsed);
  const name = firstLine(note.collapsed ? ta.value : "") || (note.collapsed ? tr("Sticky note") : "");
  $("title").textContent = name;
  document.title = firstLine(ta.value || note.text) || tr("Sticky note");
  $("top").setAttribute("aria-pressed", note.onTop);
  $("top").title = note.onTop ? tr("Keep on top: on") : tr("Keep on top: off");
  $("fold").setAttribute("aria-expanded", !note.collapsed);
  $("fold").title = note.collapsed ? tr("Expand") : tr("Collapse");
}
const showError = r => { $("err").hidden = r.ok; if (!r.ok) $("err").textContent = tr("Not saved ({error})", { error: r.error }); return r.ok; };
async function change(patch) {
  const r = await window.sticky.update(patch);
  if (showError(r)) { note = r.value; draw(); }
  return r.ok;
}

window.sticky.get().then(n => { if (n) { note = n; draw(); if (!n.text) ta.focus(); } });
window.sticky.onData(n => { if (!n) return; note = n; draw(); });
window.sticky.onLang(l => { window.I18N.setLang(l.lang, l.strings); window.I18N.translateDom(document); draw(); });

ta.oninput = async () => {
  dirty = true;
  if (await change({ text: ta.value })) dirty = false;
};
window.addEventListener("beforeunload", () => { if (dirty) window.sticky.flush(ta.value); });
$("err").onclick = () => change({ text: ta.value });

$("color").onclick = () => note && change({ color: COLORS[(COLORS.indexOf(note.color) + 1) % COLORS.length] });
$("top").onclick = () => note && change({ onTop: !note.onTop });
$("fold").onclick = () => note && change({ collapsed: !note.collapsed });
$("add").onclick = () => window.sticky.action("new");
$("close").onclick = () => window.sticky.action("close");
