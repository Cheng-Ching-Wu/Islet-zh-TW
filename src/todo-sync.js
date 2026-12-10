// zh-TW fork: the to-do list synced between computers, in the same cloud drive folder as the sticky notes
// (src/sticky-sync.js runs this after the notes, with the folder chosen there).
//
//   <chosen folder>/Islet Sync/
//     todos/<id>.json          one file per task or subtask: text, done (and when), deadline, parent, place
//     todos-deleted/<id>.json  a task deleted for good, kept 90 days so other computers delete it too
//
// Collapsed or not, and which reminders were shown, stay per computer.
// Merge: three-way, field by field, against the state of the last sync (the "base"); when both sides changed
// the same field the newer task wins. A deletion only wins over edits made before it. A subtask whose parent
// is gone becomes a task of its own rather than being lost. Local state is in userData/todo-sync.json.
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const todos = require("./todos");

const FOLDER = "Islet Sync";
const KEYS = ["text", "done", "due", "parent", "order"]; // doneAt goes with done
const KEEP_DELETED = 90 * 24 * 60 * 60 * 1000;
const ID = /^[a-z0-9]{4,24}$/;

// ---- the synced part of a task ----
function synced(t) {
  const c = todos.clean({ ...t, children: [] });
  if (!c) return null;
  return {
    id: c.id, text: c.text, done: c.done, doneAt: c.doneAt, due: c.due, at: c.at, modifiedAt: c.modifiedAt,
    parent: typeof t.parent === "string" && ID.test(t.parent) && t.parent !== c.id ? t.parent : null,
    order: Number.isFinite(t.order) ? t.order : 0,
  };
}
const same = (a, b, k) => k === "due" ? JSON.stringify(a?.due ?? null) === JSON.stringify(b?.due ?? null)
  : k === "done" ? a?.done === b?.done && (a?.doneAt ?? null) === (b?.doneAt ?? null)
  : a?.[k] === b?.[k];
const sameItem = (a, b) => !!a && !!b && KEYS.every(k => same(a, b, k));

function mergeItem(base, local, remote) {
  if (!local) return remote;
  if (!remote) return local;
  const newer = (remote.modifiedAt || 0) > (local.modifiedAt || 0) ? remote : local;
  const out = { id: local.id, at: Math.min(local.at, remote.at), modifiedAt: Math.max(local.modifiedAt || 0, remote.modifiedAt || 0) };
  for (const k of KEYS) {
    const from = same(local, remote, k) ? local
      : (() => {
        const lc = !base || !same(local, base, k), rc = !base || !same(remote, base, k);
        return lc && rc ? newer : lc ? local : remote;
      })();
    out[k] = from[k];
    if (k === "done") out.doneAt = from.doneAt;
  }
  return out;
}

// ---- one run, without any I/O ----
// local / remote / base: { id -> item }; localDeleted / remoteDeleted: { id -> time }
function plan({ local, remote, base, localDeleted, remoteDeleted, now }) {
  const ids = new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(localDeleted), ...Object.keys(remoteDeleted)]);
  const next = {}, writes = [], removes = [], tombstones = {}, dropTombstones = [], nextBase = {};
  const report = { uploaded: 0, downloaded: 0, deleted: 0, conflicts: 0 };
  let localChanged = false;
  for (const id of ids) {
    if (!ID.test(id)) continue;
    const l = local[id] || null, r = remote[id] || null, b = base[id] || null;
    const deletedAt = Math.max(localDeleted[id] || 0, remoteDeleted[id] || 0);
    const alive = [l, r].filter(t => t && t.modifiedAt > deletedAt);
    if (deletedAt && !alive.length) {
      if (l) { localChanged = true; report.deleted++; }
      if (r) removes.push(id);
      if (!remoteDeleted[id] || remoteDeleted[id] < deletedAt) tombstones[id] = deletedAt;
      continue;
    }
    if (deletedAt) dropTombstones.push(id); // changed after it was deleted somewhere: the change wins
    const lv = alive.includes(l) ? l : null, rv = alive.includes(r) ? r : null;
    const item = mergeItem(lv && rv ? b : null, lv, rv);
    if (!item) continue;
    next[id] = item;
    if (!lv || !sameItem(lv, item)) { localChanged = true; if (!lv) report.downloaded++; }
    if (!rv || !sameItem(rv, item) || rv.modifiedAt !== item.modifiedAt) { writes.push(item); if (!rv) report.uploaded++; }
    nextBase[id] = item;
  }
  const expired = Object.entries(remoteDeleted).filter(([, t]) => now - t > KEEP_DELETED).map(([id]) => id);
  return { items: next, localChanged, writes, removes, tombstones, dropTombstones: [...new Set([...dropTombstones, ...expired])], base: nextBase, report };
}

// flat items back into the list: tasks by place, subtasks under their parent. A subtask whose parent is gone,
// or is itself a subtask, becomes a task. Collapsed comes from this computer's list.
function build(items, previous = []) {
  const collapsed = new Set(previous.filter(t => t.collapsed).map(t => t.id));
  const all = Object.values(items);
  const byOrder = (a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const topIds = new Set(all.filter(t => !t.parent || !items[t.parent] || items[t.parent].parent).map(t => t.id));
  const strip = ({ parent, order, ...t }) => t;
  return all.filter(t => topIds.has(t.id)).sort(byOrder).map(t => ({
    ...strip(t),
    children: all.filter(c => !topIds.has(c.id) && c.parent === t.id).sort(byOrder).map(strip),
    collapsed: collapsed.has(t.id),
  }));
}

// ---- the folder ----
const root = folder => path.join(folder, FOLDER);
async function readJson(f) { return JSON.parse(await fsp.readFile(f, "utf8")); }
async function list(dir) {
  try { return await fsp.readdir(dir); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
}
async function writeFileAtomic(f, data) {
  const tmp = `${f}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  try { await fsp.writeFile(tmp, data); await fsp.rename(tmp, f); }
  catch (e) { await fsp.rm(tmp, { force: true }).catch(() => {}); throw e; }
}

async function readFolder(folder, base) {
  const dir = root(folder), warnings = [];
  const names = await list(path.join(dir, "todos")), gone = await list(path.join(dir, "todos-deleted"));
  const items = {}, deleted = {}, duplicates = [];
  for (const name of (names || []).filter(n => n.endsWith(".json"))) {
    let t;
    try { t = await readJson(path.join(dir, "todos", name)); } catch (e) { warnings.push(`${name}: ${e.message}`); continue; }
    const item = t && typeof t.id === "string" && ID.test(t.id) && name.startsWith(t.id) ? synced(t) : null;
    if (!item || item.id !== t.id) { warnings.push(`${name}: not a task`); continue; }
    if (name === `${t.id}.json`) items[t.id] = item;
    else duplicates.push({ name, item });
  }
  // a drive's conflict copy (`<id> (1).json`) is another version of its task
  for (const { item } of duplicates) items[item.id] = mergeItem(base[item.id] || null, items[item.id] || null, item);
  for (const name of (gone || []).filter(n => n.endsWith(".json"))) {
    try {
      const d = await readJson(path.join(dir, "todos-deleted", name));
      if (d && ID.test(d.id) && Number.isFinite(d.deletedAt)) deleted[d.id] = Math.max(deleted[d.id] || 0, d.deletedAt);
    } catch (e) { warnings.push(`${name}: ${e.message}`); }
  }
  return { items, deleted, duplicates: duplicates.map(d => d.name), duplicateIds: [...new Set(duplicates.map(d => d.item.id))], warnings };
}

// ---- local state ----
const stateFile = dir => path.join(dir, "todo-sync.json");
function loadState(dir) {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(dir), "utf8"));
    return { base: s.base && typeof s.base === "object" ? s.base : {}, deleted: s.deleted && typeof s.deleted === "object" ? s.deleted : {} };
  } catch { return { base: {}, deleted: {} }; }
}

// store: { load(), write(list), changed() }: the to-do file, and telling the notch it changed
function create({ dir, store, now = () => Date.now() }) {
  let state = loadState(dir);
  const persist = () => { try { todos.writeAtomic(stateFile(dir), JSON.stringify(state)); } catch (e) { console.warn("todo sync state", e.message); } };
  const flat = list => Object.fromEntries([...todos.flatten(list).values()].map(t => [t.id, synced(t)]).filter(([, t]) => t));

  // returns { report, again }: again when the list changed here during the run, so nothing was applied
  async function runOnce(folder) {
    const before = store.load(), snapshot = JSON.stringify(before);
    const remote = await readFolder(folder, state.base);
    const p = plan({ local: flat(before), remote: remote.items, base: state.base, localDeleted: state.deleted, remoteDeleted: remote.deleted, now: now() });
    for (const id of remote.duplicateIds) if (p.base[id] && !p.writes.some(t => t.id === id)) p.writes.push(p.base[id]);
    if (p.localChanged) {
      if (JSON.stringify(store.load()) !== snapshot) return { report: null, again: true };
      store.write(build(p.items, before));
      store.changed();
    }
    const dirRoot = root(folder);
    await fsp.mkdir(path.join(dirRoot, "todos"), { recursive: true });
    await fsp.mkdir(path.join(dirRoot, "todos-deleted"), { recursive: true });
    const failed = new Set(), warnings = [...remote.warnings];
    const attempt = async (id, fn) => { try { await fn(); } catch (e) { failed.add(id); warnings.push(`${id}: ${e.message}`); } };
    for (const t of p.writes) await attempt(t.id, () => writeFileAtomic(path.join(dirRoot, "todos", `${t.id}.json`), JSON.stringify({ v: 1, ...t }, null, 1)));
    for (const id of p.removes) await attempt(id, () => fsp.rm(path.join(dirRoot, "todos", `${id}.json`), { force: true }));
    for (const [id, deletedAt] of Object.entries(p.tombstones)) await attempt(id, () => writeFileAtomic(path.join(dirRoot, "todos-deleted", `${id}.json`), JSON.stringify({ id, deletedAt })));
    for (const id of p.dropTombstones) await attempt(id, () => fsp.rm(path.join(dirRoot, "todos-deleted", `${id}.json`), { force: true }));
    for (const name of remote.duplicates) await fsp.rm(path.join(dirRoot, "todos", name), { force: true }).catch(e => warnings.push(`${name}: ${e.message}`));
    const base = {};
    for (const [id, t] of Object.entries(p.base)) base[id] = failed.has(id) && state.base[id] ? state.base[id] : t;
    for (const id of failed) if (!state.base[id]) delete base[id];
    const deleted = Object.fromEntries(Object.entries(state.deleted).filter(([id, t]) => now() - t < KEEP_DELETED && !p.dropTombstones.includes(id)));
    state = { base, deleted };
    persist();
    return { report: { ...p.report, warnings }, again: false };
  }

  return {
    runOnce,
    // deleted on this computer: remembered so other computers delete them too
    deleted(ids) {
      const t = now();
      for (const id of ids) if (ID.test(id)) state.deleted[id] = t;
      persist();
    },
    // a new folder, sync turned off, or the folder recreated: the next run merges like a first sync
    reset() { state = { ...state, base: {} }; persist(); },
  };
}

module.exports = { create, plan, mergeItem, build, readFolder, synced, KEEP_DELETED };
