// To-do list (zh-TW fork): a short list in userData/todos.json. Local only: no network, no sync.
// An item is { id, text, done, at }; the list order is the order the person arranged.
const fs = require("fs");
const path = require("path");

const MAX = 100, TEXT_MAX = 200;
const file = dir => path.join(dir, "todos.json");
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function clean(t) {
  const text = String(t?.text ?? "").replace(/\s+/g, " ").trim().slice(0, TEXT_MAX);
  if (!text) return null;
  const id = typeof t?.id === "string" && /^[a-z0-9]{4,24}$/.test(t.id) ? t.id : newId();
  return { id, text, done: t?.done === true, at: Number.isFinite(t?.at) ? t.at : Date.now() };
}
// drop empty items and repeated ids, cap the length
function cleanList(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(clean).filter(t => t && !seen.has(t.id) && seen.add(t.id)).slice(0, MAX);
}

function loadTodos(dir) {
  try { return cleanList(JSON.parse(fs.readFileSync(file(dir), "utf8"))); } catch { return []; }
}

// write to a temp file and rename it over the old one, so a failed save never damages what was stored
function writeAtomic(f, data) {
  const tmp = f + ".tmp";
  try { fs.writeFileSync(tmp, data); fs.renameSync(tmp, f); }
  catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
}

// returns the list as stored; throws when it couldn't be written, keeping the old file
function saveTodos(dir, list) {
  const out = cleanList(list);
  writeAtomic(file(dir), JSON.stringify(out, null, 1));
  return out;
}

module.exports = { loadTodos, saveTodos, clean, cleanList, writeAtomic, MAX, TEXT_MAX };
