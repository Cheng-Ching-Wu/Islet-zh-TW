// zh-TW fork: sticky notes synced between computers through a folder in a cloud drive (Google Drive, OneDrive…),
// after PinNote's folder sync. Islet never talks to a server: the drive's own app moves the files.
//
//   <chosen folder>/Islet Sync/
//     notes/<id>.json     one file per note: title, text, tags, colour, place in the list, created and modified times
//     deleted/<id>.json   a note deleted for good, kept 90 days so other computers delete it too
//
// Window position, size, on desktop, on top and collapsed stay per computer.
// Merge: three-way, field by field, against the state of the last sync (the "base"). When both sides changed
// the same field the newer note wins; tags merge as sets. A title or text that loses is not thrown away: it
// becomes a separate note marked as a conflicted copy. A deletion only wins over edits made before it.
// The place in the list goes by when the note was last dragged (orderAt), apart from modifiedAt: moving a note
// is not an edit, so it neither wins over another computer's text nor brings back a deleted note.
// Copies the drive makes on a conflict (`<id> (1).json`, `<id>-PC.json`) are merged in and removed.
// Local state (folder, base, local deletions) is in userData/sticky-sync.json.
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const stickies = require("./stickies");
const { normalizeTags } = require("./note-tags");
const { writeAtomic } = require("./todos");

const FOLDER = "Islet Sync";
const KEYS = ["title", "text", "tags", "color"];
const KEEP_DELETED = 90 * 24 * 60 * 60 * 1000;
const RUN_EVERY = 2 * 60 * 1000, AFTER_CHANGE = 20 * 1000, AT_START = 3000;
const ID = /^[a-z0-9]{4,24}$/;

// ---- the synced part of a note ----
function synced(n) {
  const c = stickies.clean(n);
  return { id: c.id, title: c.title, text: c.text, tags: c.tags, color: c.color, at: c.at, modifiedAt: c.modifiedAt, order: c.order, orderAt: c.orderAt };
}
const sameTags = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
const same = (a, b, k) => k === "tags" ? sameTags(a?.tags, b?.tags) : a?.[k] === b?.[k];
const samePlace = (a, b) => (a.order ?? null) === (b.order ?? null) && (a.orderAt || 0) === (b.orderAt || 0);
const sameNote = (a, b) => !!a && !!b && KEYS.every(k => same(a, b, k)) && samePlace(a, b);
// the last one dragged; when neither was, the folder's, so all computers end up with the same list.
// A file written by an Islet without places has none: this computer's is kept.
function mergePlace(local, remote) {
  const from = !Number.isFinite(remote.order) ? local : !Number.isFinite(local.order) || (remote.orderAt || 0) >= (local.orderAt || 0) ? remote : local;
  return { order: from.order ?? null, orderAt: from.orderAt || 0 };
}

// tags as sets: what both kept, plus what either side added since the base
function mergeTags(base, local, remote) {
  if (!base) return normalizeTags([...local, ...remote]);
  const had = new Set(base), l = new Set(local), r = new Set(remote);
  return normalizeTags([...local, ...remote].filter(t => had.has(t) ? l.has(t) && r.has(t) : true));
}

// { note, conflict }: conflict is the losing side's title and text when both sides changed them differently
function mergeNote(base, local, remote) {
  if (!local) return { note: remote, conflict: null };
  if (!remote) return { note: local, conflict: null };
  const newer = (remote.modifiedAt || 0) > (local.modifiedAt || 0) ? remote : local;
  const older = newer === local ? remote : local;
  const out = { id: local.id, at: Math.min(local.at, remote.at), modifiedAt: Math.max(local.modifiedAt || 0, remote.modifiedAt || 0), ...mergePlace(local, remote) };
  let lost = false;
  for (const k of KEYS) {
    if (same(local, remote, k)) { out[k] = local[k]; continue; }
    const lc = !base || !same(local, base, k), rc = !base || !same(remote, base, k);
    if (k === "tags") { out.tags = lc && rc ? mergeTags(base?.tags, local.tags, remote.tags) : lc ? local.tags : remote.tags; continue; }
    if (lc && rc) { out[k] = newer[k]; if (k === "title" || k === "text") lost = true; }
    else out[k] = lc ? local[k] : remote[k];
  }
  const conflict = lost && (older.text.trim() || older.title.trim()) ? { ...older } : null;
  return { note: out, conflict };
}

// ---- one run, without any I/O ----
// local: the notes now; remote: { id -> note } (drive copies already merged in); base: { id -> note };
// localDeleted / remoteDeleted: { id -> time }; busy(id): being edited, left for the next run.
// Returns what to change on each side; nothing is changed here.
function plan({ local, remote, base, localDeleted, remoteDeleted, now, busy = () => false, conflictTitle = t => t }) {
  const byId = new Map(local.map(n => [n.id, n]));
  const ids = new Set([...byId.keys(), ...Object.keys(remote), ...Object.keys(localDeleted), ...Object.keys(remoteDeleted)]);
  const next = new Map(byId), writes = [], removes = [], tombstones = {}, dropTombstones = [], copies = [];
  const nextBase = {}, report = { uploaded: 0, downloaded: 0, deleted: 0, conflicts: 0 };
  for (const id of ids) {
    if (!ID.test(id)) continue;
    const l = byId.get(id) ? synced(byId.get(id)) : null, r = remote[id] || null, b = base[id] || null;
    if (l && busy(id)) { if (b) nextBase[id] = b; continue; }
    const deletedAt = Math.max(localDeleted[id] || 0, remoteDeleted[id] || 0);
    const alive = [l, r].filter(n => n && n.modifiedAt > deletedAt);
    if (deletedAt && !alive.length) { // deleted, and nobody changed it since
      if (l) { next.delete(id); report.deleted++; }
      if (r) removes.push(id);
      if (!remoteDeleted[id] || remoteDeleted[id] < deletedAt) tombstones[id] = deletedAt;
      continue;
    }
    if (deletedAt) dropTombstones.push(id); // edited after it was deleted somewhere: the edit wins
    const lv = alive.includes(l) ? l : null, rv = alive.includes(r) ? r : null;
    const { note, conflict } = mergeNote(lv && rv ? b : null, lv, rv);
    if (!note) continue;
    if (conflict) {
      report.conflicts++;
      copies.push({ title: conflictTitle(conflict.title).slice(0, stickies.TITLE_MAX), text: conflict.text, tags: conflict.tags, color: conflict.color });
    }
    if (!lv || !sameNote(lv, note)) {
      const old = byId.get(id);
      next.set(id, stickies.clean({ ...(old || { onDesktop: false }), ...note }));
      if (!lv) report.downloaded++;
    }
    if (!rv || !sameNote(rv, note) || rv.modifiedAt !== note.modifiedAt) { writes.push(note); if (!rv) report.uploaded++; }
    nextBase[id] = note;
  }
  // old deletions are forgotten on both sides
  const expired = Object.entries(remoteDeleted).filter(([, t]) => now - t > KEEP_DELETED).map(([id]) => id);
  return { local: [...next.values()], writes, removes, tombstones, dropTombstones: [...new Set([...dropTombstones, ...expired])], copies, base: nextBase, report };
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

// { notes: { id -> note }, deleted: { id -> time }, duplicates: [file], empty, warnings }
async function readFolder(folder, base) {
  const dir = root(folder), warnings = [];
  const names = await list(path.join(dir, "notes")), gone = await list(path.join(dir, "deleted"));
  const notes = {}, deleted = {}, duplicates = [];
  for (const name of (names || []).filter(n => n.endsWith(".json"))) {
    let n;
    try { n = await readJson(path.join(dir, "notes", name)); } catch (e) { warnings.push(`${name}: ${e.message}`); continue; }
    if (!n || typeof n.id !== "string" || !ID.test(n.id) || !name.startsWith(n.id)) { warnings.push(`${name}: not a note`); continue; }
    const note = synced(n);
    if (name === `${n.id}.json`) notes[n.id] = note;
    else duplicates.push({ name, note });
  }
  // a drive's conflict copy is another version of its note
  const extra = [];
  for (const { note } of duplicates) {
    const { note: merged, conflict } = mergeNote(base[note.id] || null, notes[note.id] || null, note);
    notes[note.id] = merged;
    if (conflict) extra.push(conflict);
  }
  for (const name of (gone || []).filter(n => n.endsWith(".json"))) {
    try {
      const d = await readJson(path.join(dir, "deleted", name));
      if (d && ID.test(d.id) && Number.isFinite(d.deletedAt)) deleted[d.id] = Math.max(deleted[d.id] || 0, d.deletedAt);
    } catch (e) { warnings.push(`${name}: ${e.message}`); }
  }
  return { notes, deleted, duplicates: duplicates.map(d => d.name), duplicateIds: [...new Set(duplicates.map(d => d.note.id))], conflicts: extra, exists: names !== null || gone !== null, warnings };
}

// ---- local state ----
const stateFile = dir => path.join(dir, "sticky-sync.json");
function loadState(dir) {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(dir), "utf8"));
    return {
      folder: typeof s.folder === "string" ? s.folder : "",
      base: s.base && typeof s.base === "object" ? s.base : {},
      deleted: s.deleted && typeof s.deleted === "object" ? s.deleted : {},
      synced: s.synced === true, lastSyncAt: Number.isFinite(s.lastSyncAt) ? s.lastSyncAt : null,
    };
  } catch { return { folder: "", base: {}, deleted: {}, synced: false, lastSyncAt: null }; }
}
const saveState = (dir, s) => writeAtomic(stateFile(dir), JSON.stringify(s));

const looksLikeCloud = p => /google ?drive|my drive|我的雲端硬碟|共用雲端硬碟|shared drives|onedrive|dropbox|icloud/i.test(p || "");

// notes: { list(), apply(list, changedIds), busy(id) } from sticky-windows; onStatus(status) for Settings
// extras: more lists synced in the same folder after the notes (src/todo-sync.js): { runOnce(folder), reset() }
function create({ dir, notes, extras = [], onStatus = () => {}, tr = s => s, now = () => Date.now() }) {
  let state = loadState(dir);
  let running = null, again = false, timer = null, every = null;
  let lastError = null, lastReport = null, folderMissing = false;
  const status = () => ({
    folder: state.folder, running: !!running, lastSyncAt: state.lastSyncAt, lastError, lastReport, folderMissing,
    cloud: looksLikeCloud(state.folder),
  });
  const tell = () => onStatus(status());
  const persist = () => { try { saveState(dir, state); } catch (e) { console.warn("sticky sync state", e.message); } };

  async function runOnce() {
    const folder = state.folder;
    if (!folder) return;
    if (!fs.existsSync(folder)) { folderMissing = true; return; }
    const dirRoot = root(folder);
    const remote = await readFolder(folder, state.base);
    // synced before, but the folder is gone or empty: don't recreate it on our own (the user may have moved it)
    if (state.synced && !remote.exists) { folderMissing = true; return; }
    folderMissing = false;
    const p = plan({
      local: notes.list(), remote: remote.notes, base: state.base, localDeleted: state.deleted, remoteDeleted: remote.deleted,
      now: now(), busy: notes.busy, conflictTitle: t => (t ? `${t} · ` : "") + tr("Conflicted copy"),
    });
    const copies = [...p.copies, ...remote.conflicts.map(c => ({ title: (c.title ? `${c.title} · ` : "") + tr("Conflicted copy"), text: c.text, tags: c.tags, color: c.color }))];
    // the drive's copies were merged into the note: its own file gets the result before the copies go
    for (const id of remote.duplicateIds) if (p.base[id] && !p.writes.some(n => n.id === id)) p.writes.push(p.base[id]);
    // this computer first (nothing goes to the drive if it couldn't be stored); a failed write to the drive is tried again next time
    const applied = notes.apply(p.local, copies);
    if (!applied.ok) throw new Error(applied.error || "notes not saved");
    if (copies.length) again = true; // conflicted copies are new notes here: send them out right away
    await fsp.mkdir(path.join(dirRoot, "notes"), { recursive: true });
    await fsp.mkdir(path.join(dirRoot, "deleted"), { recursive: true });
    const failed = new Set(), warnings = [...remote.warnings];
    const attempt = async (id, fn) => { try { await fn(); } catch (e) { failed.add(id); warnings.push(`${id}: ${e.message}`); } };
    for (const n of p.writes) await attempt(n.id, () => writeFileAtomic(path.join(dirRoot, "notes", `${n.id}.json`), JSON.stringify({ v: 1, ...n }, null, 1)));
    for (const id of p.removes) await attempt(id, () => fsp.rm(path.join(dirRoot, "notes", `${id}.json`), { force: true }));
    for (const [id, deletedAt] of Object.entries(p.tombstones)) await attempt(id, () => writeFileAtomic(path.join(dirRoot, "deleted", `${id}.json`), JSON.stringify({ id, deletedAt })));
    for (const id of p.dropTombstones) await attempt(id, () => fsp.rm(path.join(dirRoot, "deleted", `${id}.json`), { force: true }));
    for (const name of remote.duplicates) await fsp.rm(path.join(dirRoot, "notes", name), { force: true }).catch(e => warnings.push(`${name}: ${e.message}`));
    // the base moves on only where both sides now agree
    const base = {};
    for (const [id, n] of Object.entries(p.base)) base[id] = failed.has(id) && state.base[id] ? state.base[id] : n;
    for (const id of failed) if (!state.base[id]) delete base[id];
    const deleted = Object.fromEntries(Object.entries(state.deleted).filter(([id, t]) => now() - t < KEEP_DELETED && !p.dropTombstones.includes(id)));
    const report = { ...p.report, conflicts: p.report.conflicts + remote.conflicts.length };
    state = { ...state, base, deleted, synced: true }; // the notes are done even if a list after them fails
    persist();
    for (const extra of extras) {
      const r = await extra.runOnce(folder);
      if (r.again) again = true; // changed here mid-run: merged next time
      if (!r.report) continue;
      for (const k of ["uploaded", "downloaded", "deleted", "conflicts"]) report[k] += r.report[k] || 0;
      warnings.push(...r.report.warnings);
    }
    state = { ...state, lastSyncAt: now() };
    persist();
    lastReport = { ...report, warnings: warnings.slice(0, 20) };
  }

  function run() {
    if (running) { again = true; return running; }
    if (!state.folder) return Promise.resolve(status());
    running = (async () => {
      tell();
      try { await runOnce(); lastError = null; }
      catch (e) { lastError = e.message; console.warn("sticky sync", e.message); }
      running = null;
      tell();
      if (again) { again = false; return run(); }
      return status();
    })();
    return running;
  }
  function schedule(ms) {
    clearTimeout(timer);
    if (state.folder) timer = setTimeout(run, ms);
  }
  function start() {
    clearInterval(every);
    if (!state.folder) return;
    schedule(AT_START);
    every = setInterval(run, RUN_EVERY);
  }

  return {
    status, run, start,
    stop() { clearTimeout(timer); clearInterval(every); },
    // a note was changed on this computer
    changed() { schedule(AFTER_CHANGE); },
    // a note was deleted on this computer: remembered so other computers delete it too
    deleted(id) {
      if (!ID.test(id)) return;
      state.deleted[id] = now();
      persist();
      schedule(AFTER_CHANGE);
    },
    // a new folder: merged like a first sync, so nothing is deleted
    setFolder(folder) {
      state = { ...state, folder, base: {}, synced: false, lastSyncAt: null };
      for (const extra of extras) extra.reset();
      lastError = null; lastReport = null; folderMissing = false;
      persist(); start(); tell();
      return run();
    },
    disable() {
      clearTimeout(timer); clearInterval(every);
      state = { ...state, folder: "", base: {}, synced: false, lastSyncAt: null };
      for (const extra of extras) extra.reset();
      lastError = null; lastReport = null; folderMissing = false;
      persist(); tell();
      return status();
    },
    // the folder went missing: make it again and upload this computer's notes
    recreate() {
      if (!state.folder) return Promise.resolve(status());
      try { fs.mkdirSync(path.join(root(state.folder), "notes"), { recursive: true }); }
      catch (e) { lastError = e.message; tell(); return Promise.resolve(status()); }
      state = { ...state, base: {}, synced: false };
      for (const extra of extras) extra.reset();
      folderMissing = false;
      persist();
      return run();
    },
  };
}

module.exports = { create, plan, mergeNote, mergeTags, readFolder, looksLikeCloud, FOLDER, KEEP_DELETED };
