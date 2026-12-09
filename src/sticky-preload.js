// zh-TW fork: the bridge for a sticky note on the desktop (renderer/sticky.html). It can only read and change
// its own note; main.js decides which note that is from the window, not from anything sent here.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("sticky", {
  i18n: () => ipcRenderer.sendSync("i18n:get"),
  onLang: fn => ipcRenderer.on("lang", (_, d) => fn(d)),
  get: () => ipcRenderer.invoke("sticky:get"),
  tagNames: () => ipcRenderer.invoke("sticky:tagNames"),
  update: patch => ipcRenderer.invoke("sticky:update", patch),
  flush: patch => ipcRenderer.sendSync("sticky:flush", patch), // { title, text } still being saved when the window closes
  link: href => ipcRenderer.send("sticky:link", href), // Ctrl+click: main opens web and mail links only
  hover: on => ipcRenderer.send("sticky:hover", on === true), // a note kept on top fades while not in use
  action: what => ipcRenderer.send("sticky:action", what), // "new" | "close" | "delete"
  arrange: (phase, value) => ipcRenderer.send("sticky:arrange", phase, value),
  onData: fn => ipcRenderer.on("sticky:data", (_, note) => fn(note)),
  onTags: fn => ipcRenderer.on("sticky:tags", (_, tags) => fn(tags)),
});
