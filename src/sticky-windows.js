// Sticky notes on the desktop (zh-TW fork). The notes live in stickies.js; this keeps one small frameless
// window per note that is pinned to the desktop, and answers the notch's Notes panel and the note windows.
// A note window can only change its own note: the sender's webContents decides which one.
const path = require("path");
const stickies = require("./stickies");
const { plainText } = require("./markdown-text");

const BAR = 32; // a collapsed note is just its title bar
const MIN = { width: 180, height: 96 };
// the paper colour behind the page while it loads (the same palette as renderer/sticky.css, after PinNote)
const BG = { yellow: "#fff7bf", green: "#def5d8", blue: "#dcecfc", pink: "#fce1ec", purple: "#ece3fc", gray: "#eeeeec" };
const FADED = 0.55; // a note kept on top fades while it is neither focused nor under the pointer
const DEFAULT_SIZE = { width: 260, height: 240 };
const WINDOW_KEYS = ["title", "text", "color", "onTop", "collapsed"]; // what a note window may change about itself

function register({ app, BrowserWindow, screen, ipcMain, tr, send, saveResult }) {
  const dir = () => app.getPath("userData");
  let list = null;
  const wins = new Map(), byWc = new Map(), moveTimers = new Map(), seen = new Map(); // seen: id -> { focused, hovered }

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

  // the notch gets the whole list; each note window its own note (not the one that made the change: it has it)
  function publish(exceptWc) {
    send("stickies", all());
    for (const [id, w] of wins) if (!w.isDestroyed() && w.webContents.id !== exceptWc) w.webContents.send("sticky:data", find(id) || null);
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
    w.setResizable(!note.collapsed);
    w.setMinimumSize(MIN.width, note.collapsed ? BAR : MIN.height);
    w.setSize(width, height);
  }
  function fade(id) {
    const w = wins.get(id), n = find(id), v = seen.get(id);
    if (w && !w.isDestroyed() && n && v) w.setOpacity(n.onTop && !v.focused && !v.hovered ? FADED : 1);
  }
  const isEmpty = n => !n.text.trim() && !n.title.trim();
  function open(note) {
    const b = placeFor(note);
    const w = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: note.collapsed ? BAR : b.height, minWidth: MIN.width, minHeight: note.collapsed ? BAR : MIN.height,
      frame: false, resizable: !note.collapsed, maximizable: false, minimizable: false, fullscreenable: false,
      alwaysOnTop: note.onTop, skipTaskbar: true, show: false, backgroundColor: BG[note.color], title: tr("Sticky note"),
      webPreferences: { preload: path.join(__dirname, "sticky-preload.js") },
    });
    const id = note.id, wcId = w.webContents.id;
    wins.set(id, w); byWc.set(wcId, id); seen.set(id, { focused: true, hovered: false });
    w.on("focus", () => { seen.get(id).focused = true; fade(id); });
    w.on("blur", () => { seen.get(id).focused = false; fade(id); });
    const page = path.join(__dirname, "..", "renderer", "sticky.html");
    require("./window-guard").guard(w, page); // same navigation / new-window lock as the other windows
    w.loadFile(page);
    w.once("ready-to-show", () => w.show());
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", e => e.preventDefault());
    // where it was moved or resized to, kept a moment later (a collapsed note keeps its open height)
    const remember = () => {
      clearTimeout(moveTimers.get(id));
      moveTimers.set(id, setTimeout(() => {
        const n = find(id);
        if (!n || w.isDestroyed()) return;
        const [x, y] = w.getPosition(), [width, height] = w.getSize();
        const next = all().map(s => s.id === id ? { ...s, bounds: { x, y, width, height: n.collapsed ? (n.bounds?.height || DEFAULT_SIZE.height) : height } } : s);
        if (store(next).ok) send("stickies", all());
      }, 400));
    };
    w.on("moved", remember); w.on("resized", remember);
    w.on("closed", () => {
      clearTimeout(moveTimers.get(id)); moveTimers.delete(id);
      wins.delete(id); byWc.delete(wcId); seen.delete(id);
      if (app.isQuitting) return; // quitting: notes on the desktop come back next time
      const n = find(id);
      if (n?.onDesktop) isEmpty(n) ? remove(id) : update(id, { onDesktop: false }); // closing an empty note throws it away
    });
    return w;
  }
  // make the window match the note: open, closed, on top, colour, collapsed
  function sync(note) {
    const w = wins.get(note.id);
    if (note.onDesktop && !w) return void open(note);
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
    const note = stickies.clean({ ...old, ...keep, at: "text" in keep ? Date.now() : old.at });
    const r = store(all().map(s => s.id === id ? note : s));
    if (!r.ok) return r;
    sync(find(id));
    publish(fromWc);
    return { ok: true, value: find(id) };
  }
  function add(text = "", extra = {}) {
    if (all().length >= stickies.MAX) return { ok: false, error: tr("{n} notes at most", { n: stickies.MAX }) };
    const note = { ...stickies.create(all(), text), ...extra };
    const r = store([...all(), note]);
    if (!r.ok) return r;
    sync(find(note.id));
    publish();
    return { ok: true, value: find(note.id) };
  }
  function remove(id) {
    const w = wins.get(id);
    const r = store(all().filter(s => s.id !== id));
    if (!r.ok) return r;
    if (w && !w.isDestroyed()) { wins.delete(id); w.destroy(); }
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

  // ---- a note window, about its own note ----
  const mine = e => byWc.get(e.sender.id);
  const ownPatch = p => Object.fromEntries(Object.entries(p || {}).filter(([k]) => WINDOW_KEYS.includes(k)));
  ipcMain.handle("sticky:get", e => find(mine(e)) || null);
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

  return {
    all,
    // notes pinned to the desktop come back when Islet starts
    restore: () => { for (const n of all()) if (n.onDesktop) sync(n); },
    // every title and non-empty line of every note, for universal search
    lines: () => all().flatMap(s => [s.title, ...plainText(s.text).split(/\r?\n/)].map(l => l.trim()).filter(Boolean)),
  };
}

module.exports = { register, BG, BAR };
