// zh-TW fork: one renderer process for every sticky note on the desktop. A BrowserWindow loaded on its own gets a
// process of its own; a window opened with window.open() shares its opener's. So a hidden page opens the notes.
// The price is that they also crash together: onLost() lets the caller put them back, and after a few crashes in a
// row usable() turns false so that notes get a process each again.
const path = require("path");
const { pathToFileURL } = require("url");
const { guard } = require("./window-guard");

const HOST = path.join(__dirname, "..", "renderer", "sticky-host.html");
const MAX_LOSSES = 3, LOSS_WINDOW_MS = 60 * 1000;

function stickyHost({ BrowserWindow, onLost, now = Date.now }) {
  let win = null, ready = null, losses = [], count = 0, fail = null;
  let lost = null; // rejects when the page goes away: a call into a crashed page may never settle
  const waiting = new Map(); // window.open name -> { options, attach }: only what open() asked for may open

  function start() {
    if (ready) return ready;
    const w = win = new BrowserWindow({ width: 100, height: 100, show: false, skipTaskbar: true, focusable: false, frame: false });
    guard(w, HOST);
    w.webContents.setWindowOpenHandler(({ frameName }) => {
      const ask = waiting.get(frameName);
      const options = ask && ask.options();
      if (!options) return { action: "deny" };
      return {
        action: "allow", outlivesOpener: true, overrideBrowserWindowOptions: options,
        createWindow: o => { const note = new BrowserWindow(o); ask.attach(note); return note.webContents; },
      };
    });
    w.webContents.on("render-process-gone", (_, d) => {
      if (win !== w) return;
      console.warn("sticky notes' renderer", d?.reason);
      losses.push(now());
      drop();
      onLost();
    });
    lost = new Promise((_, reject) => { fail = reject; });
    lost.catch(() => {});
    return ready = w.loadFile(HOST);
  }
  function drop() {
    const w = win;
    win = ready = null;
    fail?.(new Error("the host page is gone"));
    if (w && !w.isDestroyed()) w.destroy();
  }
  // options(): the window's options, or null when it is no longer wanted; attach(w): called before its page loads.
  // Resolves to whether the window was opened, or is no longer wanted.
  async function open(page, { options, attach }) {
    const name = `note-${++count}`;
    let done = false;
    waiting.set(name, { options: () => { const o = options(); done ||= !o; return o; }, attach: w => { done = true; attach(w); } });
    try {
      const loaded = start(), gone = lost;
      await Promise.race([loaded, gone]);
      await Promise.race([gone, win.webContents.executeJavaScript(`window.open(${JSON.stringify(pathToFileURL(page).href)}, ${JSON.stringify(name)}); 0`, true)]);
    } catch (e) { console.warn("sticky host", e.message); }
    waiting.delete(name);
    return done;
  }
  return {
    open,
    usable: () => (losses = losses.filter(t => now() - t < LOSS_WINDOW_MS)).length < MAX_LOSSES,
    release: () => { if (!waiting.size) drop(); }, // no notes left on the desktop: give the memory back
  };
}

module.exports = { stickyHost };
