const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("welcome", {
  i18n: () => ipcRenderer.sendSync("i18n:get"),
  onLang: fn => ipcRenderer.on("lang", (_, d) => fn(d)),
  load: () => ipcRenderer.invoke("welcome:load"),
  finish: choices => ipcRenderer.invoke("welcome:finish", choices),
});
