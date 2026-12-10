// zh-TW fork: sticky notes (any number; each can be pinned to the desktop), the to-do list, and their sync
// through a cloud drive folder, wired to IPC. main.js calls register() once and keeps notes and noteSync
// for startup, search and saving before an update.
const stickyWindows = require("./sticky-windows"); // Notes became sticky notes (notes.txt is migrated once)
const stickySync = require("./sticky-sync"); // off until a folder is chosen
const todoSyncModule = require("./todo-sync");
const { loadTodos, saveTodos, writeTodos, removedIds } = require("./todos");

// settingsWindow(): the settings window or null, for the sync status it shows
function register({ app, BrowserWindow, screen, ipcMain, dialog, tr, send, saveResult, snapEnabled, settingsWindow }) {
  const dir = () => app.getPath("userData");
  let noteSync = null;
  const notes = stickyWindows.register({
    app, BrowserWindow, screen, ipcMain, tr, send, saveResult, snapEnabled,
    changed: () => noteSync?.changed(), deleted: id => noteSync?.deleted(id),
  });
  // the to-do list syncs in the same folder, right after the notes (src/todo-sync.js)
  const todoSync = todoSyncModule.create({
    dir: dir(),
    store: { load: () => loadTodos(dir()), write: list => writeTodos(dir(), list), changed: () => send("todosChanged") },
  });
  noteSync = stickySync.create({
    dir: dir(), tr, extras: [todoSync],
    notes: { list: () => notes.all(), apply: notes.apply, busy: notes.busy },
    onStatus: status => { const w = settingsWindow(); if (w && !w.isDestroyed()) w.webContents.send("stickySync", status); },
  });
  ipcMain.handle("stickySync:status", () => noteSync.status());
  ipcMain.handle("stickySync:choose", async event => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const r = await dialog.showOpenDialog(owner, { title: tr("Choose a folder in your cloud drive"), properties: ["openDirectory", "createDirectory"] });
    if (r.canceled || !r.filePaths[0]) return null;
    return noteSync.setFolder(r.filePaths[0]);
  });
  ipcMain.handle("stickySync:now", () => noteSync.run());
  ipcMain.handle("stickySync:off", () => noteSync.disable());
  ipcMain.handle("stickySync:recreate", () => noteSync.recreate());
  ipcMain.handle("todosGet", () => loadTodos(dir()));
  ipcMain.handle("todosSave", (_, list) => {
    const before = loadTodos(dir());
    const result = saveResult("todos", () => saveTodos(dir(), list));
    if (result.ok) {
      const gone = removedIds(before, result.value);
      if (gone.length) todoSync.deleted(gone); // so other computers delete them too
      noteSync.changed();
    }
    return result;
  });
  return { notes, noteSync };
}

module.exports = { register };
