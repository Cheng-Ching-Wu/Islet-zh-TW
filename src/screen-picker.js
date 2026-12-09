// zh-TW fork: "Pick from screen" for the colour picker. Electron doesn't implement Chromium's EyeDropper
// (open() rejects at once with "The user canceled the selection"), so this does it itself:
// each screen is captured (desktopCapturer, at its real pixel size), a full-screen window shows that still
// image with a magnifier (renderer/picker.html), and a click there reads the pixel from the capture.
// The captures stay in memory in this process and are dropped when the pick ends; nothing is saved or sent.
const path = require("path");

// pair each display with its capture: by display id, else (ids missing) in the same order
function matchSources(sources, displays) {
  const byId = new Map(sources.filter(s => s.display_id).map(s => [String(s.display_id), s]));
  return displays.map((display, i) => ({ display, source: byId.get(String(display.id)) || (byId.size ? null : sources[i]) || null }))
    .filter(p => p.source);
}

// a point in the window (DIP, relative to the display) -> the pixel of a capture of `size` covering `bounds`
function pointToPixel(x, y, bounds, size) {
  const clamp = (v, max) => Math.min(max - 1, Math.max(0, Math.floor(v)));
  return { px: clamp(x * size.width / bounds.width, size.width), py: clamp(y * size.height / bounds.height, size.height) };
}

// "#rrggbb" of one pixel of a raw bitmap, BGRA on Windows (NativeImage.toBitmap); null when outside it
function hexAt(bitmap, width, px, py, order = "bgra") {
  const i = (py * width + px) * 4;
  if (!bitmap || px < 0 || py < 0 || px >= width || i + 3 >= bitmap.length) return null;
  const [r, g, b] = order === "rgba" ? [bitmap[i], bitmap[i + 1], bitmap[i + 2]] : [bitmap[i + 2], bitmap[i + 1], bitmap[i]];
  return "#" + [r, g, b].map(n => n.toString(16).padStart(2, "0")).join("");
}

function register({ BrowserWindow, screen, ipcMain, desktopCapturer, windowGuard }) {
  let session = null; // { resolve, wins: [], byWc: Map(webContentsId -> { img, size, bounds, bitmap }) }

  function finish(hex) {
    const s = session;
    if (!s) return;
    session = null;
    for (const w of s.wins) if (!w.isDestroyed()) w.destroy();
    s.resolve(hex);
  }

  async function pick() {
    if (session) return null; // already picking
    const displays = screen.getAllDisplays();
    const px = d => ({ width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) });
    const thumbnailSize = { width: Math.max(...displays.map(d => px(d).width)), height: Math.max(...displays.map(d => px(d).height)) };
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize });
    const pairs = matchSources(sources, displays).filter(p => !p.source.thumbnail.isEmpty());
    if (!pairs.length) throw new Error("no screen could be captured");
    const page = path.join(__dirname, "..", "renderer", "picker.html");
    const cursor = screen.getCursorScreenPoint();
    return new Promise(resolve => {
      session = { resolve, wins: [], byWc: new Map() };
      const mine = session;
      for (const { display, source } of pairs) {
        const img = source.thumbnail;
        const w = new BrowserWindow({
          ...display.bounds, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
          fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false,
          enableLargerThanScreen: true, title: "Islet",
          // transparent (a layered window): an opaque borderless window covering a whole screen is taken for
          // a full-screen game, and the GPU driver may switch the monitor's mode (G-SYNC, hybrid graphics),
          // which blanks the screen like changing its input. A layered window always goes through DWM.
          transparent: true, backgroundColor: "#00000000",
          webPreferences: { preload: path.join(__dirname, "picker-preload.js") },
        });
        w.setAlwaysOnTop(true, "screen-saver"); // above the notch
        windowGuard?.guard(w, page);
        mine.wins.push(w);
        mine.byWc.set(w.webContents.id, {
          img, size: img.getSize(), bounds: display.bounds, bitmap: null,
          // shown only once the page has painted the capture (picker:shown), so no empty frame flashes first
          show() {
            if (session !== mine || w.isDestroyed() || w.isVisible()) return;
            w.setBounds(display.bounds); // exact, also on a screen with another scale
            const here = cursor.x >= display.bounds.x && cursor.x < display.bounds.x + display.bounds.width &&
              cursor.y >= display.bounds.y && cursor.y < display.bounds.y + display.bounds.height;
            if (here) { w.show(); w.focus(); } else w.showInactive();
            w.moveTop();
          },
        });
        // switching to another app ends the pick, so a forgotten picker never covers the screens
        w.on("blur", () => setTimeout(() => { if (session === mine && !mine.wins.some(x => !x.isDestroyed() && x.isFocused())) finish(null); }, 150));
        w.on("closed", () => { if (session === mine) finish(null); });
        w.loadFile(page);
      }
      // a page that never paints its capture must not leave the pick hanging with nothing on screen
      setTimeout(() => { if (session === mine && !mine.wins.some(x => !x.isDestroyed() && x.isVisible())) finish(null); }, 5000);
    });
  }

  const part = e => session?.byWc.get(e.sender.id);
  ipcMain.handle("pickColor", async () => {
    try { return { ok: true, value: await pick() }; }
    catch (e) { console.warn("pickColor", e.message); finish(null); return { ok: false, error: e.message }; }
  });
  ipcMain.handle("picker:image", e => { const p = part(e); return p ? p.img.toDataURL() : null; });
  ipcMain.on("picker:pick", (e, x, y) => {
    const p = part(e);
    if (!p || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const { px, py } = pointToPixel(x, y, p.bounds, p.size);
    p.bitmap ??= p.img.toBitmap();
    finish(hexAt(p.bitmap, p.size.width, px, py));
  });
  ipcMain.on("picker:shown", e => part(e)?.show());
  ipcMain.on("picker:cancel", e => { if (part(e)) finish(null); });
  return { pick, cancel: () => finish(null) };
}

module.exports = { register, matchSources, pointToPixel, hexAt };
