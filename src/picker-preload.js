// zh-TW fork: the bridge for a full-screen colour-picking window (renderer/picker.html). It can only fetch
// the capture of its own screen and report one click or a cancel; main reads the pixel itself.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("picker", {
  i18n: () => ipcRenderer.sendSync("i18n:get"),
  image: () => ipcRenderer.invoke("picker:image"), // a PNG data URL of this screen, frozen when picking began
  pick: (x, y) => ipcRenderer.send("picker:pick", x, y), // where was clicked, in this window
  shown: () => ipcRenderer.send("picker:shown"), // the capture is painted: the window may appear
  cancel: () => ipcRenderer.send("picker:cancel"),
});
