// Sticky notes (zh-TW fork): replaces the single quick-notes text with any number of notes, each of which
// can be pinned to the desktop as its own small window. Kept in userData/stickies.json; synced between computers
// only when the user picks a folder for it (src/sticky-sync.js).
// Each note keeps its text, tags, desktop visibility and window bounds locally.
// The first time, the old userData/notes.txt becomes the first note (the file itself is left alone).
const fs = require("fs");
const path = require("path");
const { loadNotes } = require("./notes");
const { writeAtomic } = require("./todos");
const markdownText = require("./markdown-text");
const { normalizeTags } = require("./note-tags");

// MAX: how many notes can be made here; LIMIT: how many are kept (notes synced from other computers can pass MAX)
const MAX = 50, LIMIT = 500, TEXT_MAX = 20000, TITLE_MAX = 100;
const COLORS = ["yellow", "blue", "green", "pink", "purple", "gray"]; // PinNote order
const file = dir => path.join(dir, "stickies.json");
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function cleanBounds(b) {
  if (!b || typeof b !== "object") return null;
  const n = k => Math.round(Number(b[k]));
  const out = { x: n("x"), y: n("y"), width: n("width"), height: n("height") };
  if (!Object.values(out).every(Number.isFinite)) return null;
  out.width = Math.min(1200, Math.max(180, out.width));
  out.height = Math.min(1200, Math.max(96, out.height));
  return out;
}

function clean(s) {
  if (!s || typeof s !== "object") return null;
  const out = {
    id: typeof s.id === "string" && /^[a-z0-9]{4,24}$/.test(s.id) ? s.id : newId(),
    title: typeof s.title === "string" ? s.title.replace(/[\r\n]+/g, " ").slice(0, TITLE_MAX) : "",
    text: typeof s.text === "string" ? s.text.slice(0, TEXT_MAX) : "",
    tags: normalizeTags(s.tags),
    color: COLORS.includes(s.color) ? s.color : COLORS[0],
    onDesktop: s.onDesktop === true,
    onTop: s.onTop !== false,
    collapsed: s.collapsed === true,
    bounds: cleanBounds(s.bounds),
    at: Number.isFinite(s.at) ? s.at : Date.now(),
  };
  // when the title, text, tags or colour last changed (what sync compares); older files only had `at`
  out.modifiedAt = Number.isFinite(s.modifiedAt) ? s.modifiedAt : out.at;
  // its place in the list, and when it was last dragged there (0: never); cleanList gives a place to notes without one
  out.order = Number.isFinite(s.order) ? s.order : null;
  out.orderAt = Number.isFinite(s.orderAt) ? s.orderAt : 0;
  return out;
}
function cleanList(list) {
  const seen = new Set();
  const out = (Array.isArray(list) ? list : []).map(clean).filter(s => s && !seen.has(s.id) && seen.add(s.id)).slice(0, LIMIT);
  let last = lastOrder(out);
  for (const s of out) if (s.order === null) s.order = last += STEP; // from before notes had places: they keep their sequence, at the end
  return out.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
}
const STEP = 1000; // room between two places, for notes dragged in between
const lastOrder = list => list.reduce((max, s) => Math.max(max, s.order ?? 0), 0);

// the list with note `id` dragged to where `targetId` is. Only the dragged note gets a new place, so two
// computers can each move different notes; all are numbered again only when there is no room left between two.
function move(list, id, targetId, now = Date.now()) {
  const from = list.findIndex(s => s.id === id), to = list.findIndex(s => s.id === targetId);
  if (from < 0 || to < 0 || from === to) return list;
  const next = [...list];
  next.splice(to, 0, next.splice(from, 1)[0]);
  const before = next[to - 1]?.order, after = next[to + 1]?.order;
  const order = before === undefined ? after - STEP : after === undefined ? before + STEP : (before + after) / 2;
  if (order === before || order === after) return next.map((s, i) => ({ ...s, order: (i + 1) * STEP, orderAt: now }));
  next[to] = { ...next[to], order, orderAt: now };
  return next;
}

// a new note, in the next colour after the last one so neighbours differ
function create(list, text = "") {
  const last = list.at(-1)?.color;
  return clean({ id: newId(), text, color: COLORS[(COLORS.indexOf(last) + 1) % COLORS.length], at: Date.now(), order: lastOrder(list) + STEP });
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

// the first line of the text (Markdown, shown as plain text), for a note without a title
const firstLine = s => markdownText.firstLine(s?.text);
// what a note is called in lists: its title, else its first line
const title = s => String(s?.title || "").trim().slice(0, 80) || firstLine(s);

module.exports = { loadStickies, saveStickies, clean, cleanList, create, move, title, firstLine, COLORS, MAX, LIMIT, TEXT_MAX, TITLE_MAX };
