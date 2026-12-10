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
  const done = t?.done === true, at = Number.isFinite(t?.at) ? t.at : Date.now();
  return {
    id, text, done, at, due: deadline(t?.due), doneAt: done && Number.isFinite(t?.doneAt) ? t.doneAt : null,
    modifiedAt: Number.isFinite(t?.modifiedAt) ? t.modifiedAt : at, // set by saveTodos (stamp); used by sync
  };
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

// ---- flat view, for sync: one entry per task or subtask, with its parent and its place in the list ----
const SYNC_KEYS = ["text", "done", "doneAt", "due", "parent", "order"];
function flatten(list) {
  const out = new Map();
  list.forEach((task, order) => {
    out.set(task.id, { ...task, parent: null, order, children: undefined, collapsed: undefined });
    (task.children || []).forEach((child, i) => out.set(child.id, { ...child, parent: task.id, order: i }));
  });
  return out;
}
const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const changedItem = (a, b) => SYNC_KEYS.some(k => !sameValue(a[k], b[k]));
// modifiedAt: kept where nothing synced changed since the stored list, else now
function stamp(before, list, now) {
  const old = flatten(before), next = flatten(list);
  const mark = item => {
    const was = old.get(item.id), flat = next.get(item.id);
    return { ...item, modifiedAt: was && !changedItem(was, flat) ? was.modifiedAt : now };
  };
  return list.map(task => ({ ...mark(task), children: (task.children || []).map(mark) }));
}
const removedIds = (before, after) => { const now = flatten(after); return [...flatten(before).keys()].filter(id => !now.has(id)); };

// returns the list as stored; throws when it couldn't be written, keeping the old file
function saveTodos(dir, list, now = Date.now()) {
  const out = stamp(loadTodos(dir), cleanList(list), now);
  writeAtomic(file(dir), JSON.stringify(out, null, 1));
  return out;
}
// as it is, modifiedAt included: for sync, which already decided every item's time
function writeTodos(dir, list) {
  const out = cleanList(list);
  writeAtomic(file(dir), JSON.stringify(out, null, 1));
  return out;
}

module.exports = { loadTodos, saveTodos, writeTodos, clean, cleanList, writeAtomic, flatten, removedIds, SYNC_KEYS, MAX, TEXT_MAX };
