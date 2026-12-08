// zh-TW fork: the bridge for a sticky note on the desktop (renderer/sticky.html). It can only read and change
// its own note; main.js decides which note that is from the window, not from anything sent here.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("sticky", {
  i18n: () => ipcRenderer.sendSync("i18n:get"),
  onLang: fn => ipcRenderer.on("lang", (_, d) => fn(d)),
  get: () => ipcRenderer.invoke("sticky:get"),
  update: patch => ipcRenderer.invoke("sticky:update", patch),
  flush: text => ipcRenderer.sendSync("sticky:flush", text),
  action: what => ipcRenderer.send("sticky:action", what), // "new" | "close"
  onData: fn => ipcRenderer.on("sticky:data", (_, note) => fn(note)),
});
