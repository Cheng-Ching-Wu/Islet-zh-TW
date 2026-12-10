// To-do list (zh-TW fork): a short list in userData/todos.json. Local only: no network, no sync.
// The top-level array keeps the user's order. Each task can have a local deadline and one level of children.
const fs = require("fs");
const path = require("path");
const { deadline } = require("./todo-model");

const MAX = 100, TEXT_MAX = 200;
const file = dir => path.join(dir, "todos.json");
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function fields(t) {
  const text = String(t?.text ?? "").replace(/\s+/g, " ").trim().slice(0, TEXT_MAX);
  if (!text) return null;
  const id = typeof t?.id === "string" && /^[a-z0-9]{4,24}$/.test(t.id) ? t.id : newId();
  const done = t?.done === true;
  return { id, text, done, at: Number.isFinite(t?.at) ? t.at : Date.now(), due: deadline(t?.due), doneAt: done && Number.isFinite(t?.doneAt) ? t.doneAt : null };
}
function distinct(list, normalize) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(normalize).filter(t => t && !seen.has(t.id) && seen.add(t.id)).slice(0, MAX);
}
function clean(t) {
  const item = fields(t);
  if (!item) return null;
  const children = distinct(t.children, fields);
  return { ...item, children, collapsed: t.collapsed === true };
}
const cleanList = list => distinct(list, clean);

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
