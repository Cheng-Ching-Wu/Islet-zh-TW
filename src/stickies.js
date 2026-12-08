// Sticky notes (zh-TW fork): replaces the single quick-notes text with any number of notes, each of which
// can be pinned to the desktop as its own small window. Kept in userData/stickies.json; local only.
// A note is { id, text, color, onDesktop, onTop, collapsed, bounds: { x, y, width, height } | null, at }.
// The first time, the old userData/notes.txt becomes the first note (the file itself is left alone).
const fs = require("fs");
const path = require("path");
const { loadNotes } = require("./notes");
const { writeAtomic } = require("./todos");

const MAX = 50, TEXT_MAX = 20000;
const COLORS = ["yellow", "green", "blue", "pink", "purple", "gray"];
const file = dir => path.join(dir, "stickies.json");
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function cleanBounds(b) {
  if (!b || typeof b !== "object") return null;
  const n = k => Math.round(Number(b[k]));
  const out = { x: n("x"), y: n("y"), width: n("width"), height: n("height") };
  if (!Object.values(out).every(Number.isFinite)) return null;
  out.width = Math.min(1200, Math.max(180, out.width));
  out.height = Math.min(1200, Math.max(120, out.height));
  return out;
}

function clean(s) {
  if (!s || typeof s !== "object") return null;
  return {
    id: typeof s.id === "string" && /^[a-z0-9]{4,24}$/.test(s.id) ? s.id : newId(),
    text: typeof s.text === "string" ? s.text.slice(0, TEXT_MAX) : "",
    color: COLORS.includes(s.color) ? s.color : COLORS[0],
    onDesktop: s.onDesktop === true,
    onTop: s.onTop !== false,
    collapsed: s.collapsed === true,
    bounds: cleanBounds(s.bounds),
    at: Number.isFinite(s.at) ? s.at : Date.now(),
  };
}
function cleanList(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(clean).filter(s => s && !seen.has(s.id) && seen.add(s.id)).slice(0, MAX);
}

// a new note, in the next colour after the last one so neighbours differ
function create(list, text = "") {
  const last = list.at(-1)?.color;
  return clean({ id: newId(), text, color: COLORS[(COLORS.indexOf(last) + 1) % COLORS.length], at: Date.now() });
}

// { list, migrated }: stickies.json, or the first run's notes.txt turned into one note
function loadStickies(dir) {
  let raw;
  try { raw = fs.readFileSync(file(dir), "utf8"); }
  catch (e) {
    if (e.code !== "ENOENT") return { list: [], migrated: false, error: e.message };
    const old = loadNotes(dir);
    return { list: old.trim() ? [create([], old)] : [], migrated: true };
  }
  try { return { list: cleanList(JSON.parse(raw)), migrated: false }; }
  catch (e) {
    // unreadable: keep a copy before the next save replaces it, so nothing is lost for good
    try { fs.copyFileSync(file(dir), path.join(dir, `stickies.broken-${Date.now()}.json`)); } catch {}
    return { list: [], migrated: false, error: e.message };
  }
}

// returns the list as stored; throws when it couldn't be written, keeping the old file
function saveStickies(dir, list) {
  const out = cleanList(list);
  writeAtomic(file(dir), JSON.stringify(out, null, 1));
  return out;
}

// the first line, for lists and a collapsed note's title bar
const title = s => (String(s?.text || "").split(/\r?\n/).map(l => l.trim()).find(Boolean) || "").slice(0, 80);

module.exports = { loadStickies, saveStickies, clean, cleanList, create, title, COLORS, MAX, TEXT_MAX };
