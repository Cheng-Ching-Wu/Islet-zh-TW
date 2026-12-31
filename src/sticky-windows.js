// Sticky notes on the desktop (zh-TW fork). The notes live in stickies.js; this keeps one small frameless
// window per note that is pinned to the desktop, and answers the notch's Notes panel and the note windows.
// A note window can only change its own note: the sender's webContents decides which one.
const path = require("path");
const stickies = require("./stickies");
const { plainText } = require("./markdown-text");
const { normalizeTags } = require("./note-tags");
const { DIRECTIONS, arrangeBounds } = require("./sticky-snap");
const { sameRect } = require("./shape");
const { stickyHost } = require("./sticky-host");
const { guard } = require("./window-guard");

const BAR = 32; // a collapsed note is just its title bar
const MIN = { width: 180, height: 96 };
// the paper colour behind the page while it loads (the same palette as renderer/sticky.css, after PinNote)
const BG = { yellow: "#fff7bf", green: "#def5d8", blue: "#dcecfc", pink: "#fce1ec", purple: "#ece3fc", gray: "#eeeeec" };
const FADED = 0.55; // a note kept on top fades while it is neither focused nor under the pointer
const DEFAULT_SIZE = { width: 260, height: 240 };
const WINDOW_KEYS = ["title", "text", "tags", "color", "onTop", "collapsed"]; // what a note window may change about itself
const SYNCED_KEYS = ["title", "text", "tags", "color"]; // what other computers get (src/sticky-sync.js)
const PAGE = path.join(__dirname, "..", "renderer", "sticky.html");
const BUSY_MS = 5000; // a note changed this recently is left for the next sync

// changed(): a note's synced fields changed here; deleted(id): a note was deleted here (both for sync)
function register({ app, BrowserWindow, screen, ipcMain, tr, send, saveResult, snapEnabled, changed = () => {}, deleted = () => {} }) {
  const dir = () => app.getPath("userData");
  let list = null;
  const wins = new Map(), byWc = new Map(), moveTimers = new Map(), seen = new Map(); // seen: id -> { focused, hovered }
  const arranging = new Map(), opening = new Set(); // opening: ids whose window was asked for but isn't there yet
  const host = stickyHost({ BrowserWindow, onLost: reopen });

  function all() {
    if (!list) {
      const r = stickies.loadStickies(dir());
      list = r.list;
      if (r.error) console.warn("stickies", r.error);
      if (r.migrated && list.length) saveResult("stickies", () => (list = stickies.saveStickies(dir(), list)));
    }
    return list;
  }
  const find = id => all().find(s => s.id === id);
  const tagNames = () => normalizeTags(all().flatMap(note => note.tags));

  // the notch gets the whole list; each note window its own note (not the one that made the change: it has it)
  function publish(exceptWc) {
    send("stickies", all());
    const tags = tagNames();
    for (const [id, w] of wins) if (!w.isDestroyed()) {
      if (w.webContents.id !== exceptWc) w.webContents.send("sticky:data", find(id) || null);
      w.webContents.send("sticky:tags", tags);
    }
  }
  function store(next) {
    const r = saveResult("stickies", () => (list = stickies.saveStickies(dir(), next)));
    return r;
  }

  // ---- windows ----
  // a remembered spot that is still on a screen, else stacked down from the top right of the main screen
  function placeFor(note) {
    const b = note.bounds, onScreen = b && screen.getAllDisplays().some(d => {
      const a = d.workArea;
      return b.x < a.x + a.width - 40 && b.x + b.width > a.x + 40 && b.y >= a.y - 10 && b.y < a.y + a.height - 40;
    });
    if (onScreen) return b;
    const a = screen.getPrimaryDisplay().workArea, k = wins.size % 8;
    return { x: a.x + a.width - DEFAULT_SIZE.width - 24 - k * 28, y: a.y + 90 + k * 28, ...DEFAULT_SIZE };
  }
  function shape(w, note) {
    const [width] = w.getSize(), height = note.collapsed ? BAR : (note.bounds?.height || DEFAULT_SIZE.height);
    w.setMinimumSize(MIN.width, note.collapsed ? BAR : MIN.height);
    w.setSize(width, height);
  }
  function fade(id) {
    const w = wins.get(id), n = find(id), v = seen.get(id);
    if (w && !w.isDestroyed() && n && v) w.setOpacity(n.onTop && !v.focused && !v.hovered ? FADED : 1);
  }
  const isEmpty = n => !n.text.trim() && !n.title.trim() && !n.tags.length;
  function persistBounds(id, w) {
    clearTimeout(moveTimers.get(id)); moveTimers.delete(id);
    const note = find(id);
    if (!note || w.isDestroyed()) return true;
    const bounds = w.getBounds();
    if (note.collapsed) bounds.height = note.bounds?.height || DEFAULT_SIZE.height;
    if (sameRect(note.bounds, bounds)) return true;
    const result = store(all().map(s => s.id === id ? { ...s, bounds } : s));
    if (result.ok) send("stickies", all());
    return result.ok;
  }
  function options(note) {
    const b = placeFor(note);
    return {
      x: b.x, y: b.y, width: b.width, height: note.collapsed ? BAR : b.height, minWidth: MIN.width, minHeight: note.collapsed ? BAR : MIN.height,
      frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      alwaysOnTop: note.onTop, skipTaskbar: true, show: false, backgroundColor: BG[note.color], title: tr("Sticky note"),
      webPreferences: { preload: path.join(__dirname, "sticky-preload.js") },
    };
  }
  // the notes share one renderer (sticky-host.js); a note it can't open gets a window, and a process, of its own
  async function open(id) {
    if (opening.has(id)) return;
    opening.add(id);
    let attached = false;
    const wanted = () => { const n = find(id); return !app.isQuitting && n?.onDesktop && !wins.has(id) ? n : null; };
    try {
      const shared = host.usable() && await host.open(PAGE, {
        options: () => { const n = wanted(); return n && options(n); },
        attach: w => { attached = true; attach(id, w); },
      });
      const n = !shared && wanted();
      if (n) { const w = new BrowserWindow(options(n)); attach(id, w); w.loadFile(PAGE); }
    } catch (e) { console.warn("sticky", e.message); }
    finally { opening.delete(id); }
    if (attached && wanted()) return open(id); // the renderer crashed while this one was opening
    idle();
  }
  const idle = () => { if (!wins.size && !opening.size) host.release(); };
  // the shared renderer crashed: its windows are dead, so the notes on the desktop get new ones
  function reopen() {
    const dead = [...wins];
    wins.clear(); // first, so that "closed" doesn't take the notes off the desktop
    for (const [, w] of dead) if (!w.isDestroyed()) w.destroy();
    if (!app.isQuitting) for (const n of all()) if (n.onDesktop) sync(n);
  }
  function attach(id, w) {
    const wcId = w.webContents.id;
    wins.set(id, w); byWc.set(wcId, id); seen.set(id, { focused: true, hovered: false });
    w.on("focus", () => { seen.get(id).focused = true; fade(id); });
    w.on("blur", () => { seen.get(id).focused = false; fade(id); });
    guard(w, PAGE); // same navigation / new-window lock as the other windows
    w.once("ready-to-show", () => w.show());
    // opened with window.open(), the note's own first load asks too; guard() has already checked that it is PAGE
    w.webContents.on("will-navigate", e => { if (!["", "about:blank"].includes(w.webContents.getURL())) e.preventDefault(); });
    // where it was moved or resized to, kept a moment later (a collapsed note keeps its open height)
    const remember = () => {
      clearTimeout(moveTimers.get(id));
      if (!arranging.has(id)) moveTimers.set(id, setTimeout(() => persistBounds(id, w), 400));
    };
    w.on("moved", remember); w.on("resized", remember);
    w.on("close", () => { if (arranging.has(id) || moveTimers.has(id)) persistBounds(id, w); });
    w.on("closed", () => {
      clearTimeout(moveTimers.get(id)); moveTimers.delete(id);
      arranging.delete(id);
      const current = wins.get(id) === w; // not: deleted, or its renderer crashed (reopen)
      if (current) wins.delete(id);
      byWc.delete(wcId); seen.delete(id);
      if (app.isQuitting) return; // quitting: notes on the desktop come back next time
      setImmediate(idle);
      if (!current) return;
      const n = find(id);
      if (n?.onDesktop) isEmpty(n) ? remove(id) : update(id, { onDesktop: false }); // closing an empty note throws it away
    });
  }
  // make the window match the note: open, closed, on top, colour, collapsed
  function sync(note) {
    const w = wins.get(note.id);
    if (note.onDesktop && !w) return void open(note.id);
    if (!w || w.isDestroyed()) return;
    if (!note.onDesktop) return void w.close();
    w.setAlwaysOnTop(note.onTop);
    fade(note.id);
    w.setBackgroundColor(BG[note.color]);
    shape(w, note);
  }

  // ---- changes ----
  function update(id, patch, fromWc) {
    const old = find(id);
    if (!old) return { ok: false, error: "gone" };
    const keep = {};
    for (const k of [...WINDOW_KEYS, "onDesktop"]) if (patch && k in patch) keep[k] = patch[k];
    const edited = SYNCED_KEYS.some(k => k in keep && JSON.stringify(keep[k]) !== JSON.stringify(old[k]));
    const now = Date.now();
    const note = stickies.clean({ ...old, ...keep, at: "text" in keep ? now : old.at, modifiedAt: edited ? now : old.modifiedAt });
    const r = store(all().map(s => s.id === id ? note : s));
    if (!r.ok) return r;
    if (edited) changed();
    sync(find(id));
    publish(fromWc);
    return { ok: true, value: find(id) };
  }
  function add(text = "", extra = {}) {
    if (all().length >= stickies.MAX) return { ok: false, error: tr("{n} notes at most", { n: stickies.MAX }) };
    const note = { ...stickies.create(all(), text), ...extra };
    const r = store([...all(), note]);
    if (!r.ok) return r;
    changed();
    sync(find(note.id));
    publish();
    return { ok: true, value: find(note.id) };
  }
  function remove(id) {
    const w = wins.get(id);
    const r = store(all().filter(s => s.id !== id));
    if (!r.ok) return r;
    deleted(id);
    if (w && !w.isDestroyed()) { wins.delete(id); w.destroy(); }
    publish();
    return { ok: true, value: true };
  }

  // dragged in the Notes panel to where another note is
  function move(id, targetId) {
    const next = stickies.move(all(), id, targetId);
    if (next === all()) return { ok: true, value: true };
    const r = store(next);
    if (!r.ok) return r;
    changed();
    publish();
    return { ok: true, value: true };
  }

  // ---- the notch's Notes panel: only lists the notes; they are written on the desktop ----
  // bring a note forward: its window if it is on the desktop, else put it back there
  function show(id) {
    const n = find(id);
    if (!n) return { ok: false, error: "gone" };
    if (!n.onDesktop) return update(id, { onDesktop: true });
    const w = wins.get(id);
    if (!w || w.isDestroyed()) { sync(n); return { ok: true, value: n }; }
    if (w.isMinimized()) w.restore();
    w.show(); w.moveTop(); w.focus();
    return { ok: true, value: n };
  }
  ipcMain.handle("stickiesGet", () => all());
  ipcMain.handle("stickyNew", () => add("", { onDesktop: true })); // a new note opens on the desktop, ready for its title
  ipcMain.handle("stickyShow", (_, id) => show(id));
  ipcMain.handle("stickyDelete", (_, id) => find(id) ? remove(id) : { ok: true, value: true });
  ipcMain.handle("stickyMove", (_, id, targetId) => move(id, targetId));

  // ---- a note window, about its own note ----
  const mine = e => byWc.get(e.sender.id);
  const ownPatch = p => Object.fromEntries(Object.entries(p || {}).filter(([k]) => WINDOW_KEYS.includes(k)));
  ipcMain.handle("sticky:get", e => find(mine(e)) || null);
  ipcMain.handle("sticky:tagNames", e => mine(e) ? tagNames() : []);
  ipcMain.on("sticky:arrange", (e, phase, value) => {
    const id = mine(e), w = wins.get(id);
    if (!w || w.isDestroyed()) return;
    if (phase === "start" && DIRECTIONS.includes(value) && (value === "move" || !find(id)?.collapsed)) {
      clearTimeout(moveTimers.get(id)); moveTimers.delete(id);
      arranging.set(id, { point: screen.getCursorScreenPoint(), bounds: w.getBounds(), direction: value });
      return;
    }
    const drag = arranging.get(id);
    if (!drag) return;
    if (phase === "end") {
      arranging.delete(id);
      persistBounds(id, w);
      return;
    }
    if (phase !== "move") return;
    const current = screen.getCursorScreenPoint();
    const snap = snapEnabled() && value !== true;
    const bounds = arrangeBounds(drag.bounds, { x: current.x - drag.point.x, y: current.y - drag.point.y }, drag.direction, {
      snap, min: MIN, work: screen.getDisplayNearestPoint(current).workArea,
      others: snap ? [...wins.values()].filter(other => other !== w && !other.isDestroyed() && other.isVisible()).map(other => other.getBounds()) : [],
    });
    if (!sameRect(w.getBounds(), bounds)) w.setBounds(bounds);
  });
  ipcMain.handle("sticky:update", (e, patch) => mine(e) ? update(mine(e), ownPatch(patch), e.sender.id) : { ok: false, error: "gone" });
  ipcMain.on("sticky:flush", (e, patch) => { e.returnValue = mine(e) ? update(mine(e), ownPatch(patch), e.sender.id) : { ok: false, error: "gone" }; });
  // Ctrl+click on a link in a note: web and mail links open in the system browser, nothing else
  ipcMain.on("sticky:link", (e, href) => {
    if (!mine(e) || typeof href !== "string" || href.length > 2048) return;
    let u; try { u = new URL(href); } catch { return; }
    if (["https:", "http:", "mailto:"].includes(u.protocol)) require("electron").shell.openExternal(u.href).catch(err => console.warn("sticky link", err.message));
  });
  ipcMain.on("sticky:hover", (e, on) => { const id = mine(e), v = id && seen.get(id); if (v) { v.hovered = on === true; fade(id); } });
  ipcMain.on("sticky:action", (e, what) => {
    const id = mine(e);
    if (!id) return;
    if (what === "close") { const n = find(id); if (n) isEmpty(n) ? remove(id) : update(id, { onDesktop: false }); }
    if (what === "delete") remove(id);
    if (what === "new") {
      const w = wins.get(id), [x, y] = w && !w.isDestroyed() ? w.getPosition() : [null, null];
      add("", { onDesktop: true, bounds: x === null ? null : { x: x + 28, y: y + 28, ...DEFAULT_SIZE } });
    }
  });

  // ---- sync: take the merged list (and conflicted copies as new notes) from src/sticky-sync.js ----
  function apply(next, copies = []) {
    let merged = next;
    for (const c of copies) merged = [...merged, { ...stickies.create(merged, c.text), title: c.title, tags: c.tags, color: c.color }];
    if (JSON.stringify(stickies.cleanList(merged)) === JSON.stringify(all())) return { ok: true };
    const r = store(merged);
    if (!r.ok) return r;
    const ids = new Set(all().map(n => n.id));
    for (const [id, w] of [...wins]) if (!ids.has(id) && !w.isDestroyed()) { wins.delete(id); w.destroy(); } // deleted on another computer
    for (const n of all()) if (wins.has(n.id)) sync(n);
    publish();
    return { ok: true };
  }
  // being edited: its window has the focus (the editor keeps what is typed over a new text), or it just changed
  const busy = id => !!seen.get(id)?.focused || Date.now() - (find(id)?.modifiedAt || 0) < BUSY_MS;

  return {
    all, apply, busy,
    openWindows: () => [...wins.values()],
    savePositions: () => [...wins].map(([id, w]) => persistBounds(id, w)).every(Boolean),
    // notes pinned to the desktop come back when Islet starts
    restore: () => { for (const n of all()) if (n.onDesktop) sync(n); },
    // every title and non-empty line of every note, for universal search
    lines: () => all().flatMap(s => [s.title, ...plainText(s.text).split(/\r?\n/)].map(l => l.trim()).filter(Boolean)),
  };
}

module.exports = { register, BG, BAR };
