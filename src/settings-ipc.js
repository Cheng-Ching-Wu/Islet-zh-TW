// zh-TW fork: settings-window IPC for what this fork adds: Copilot and Gemini usage, calendar
// subscriptions (ICS) and the home layout. main.js calls register() once.
const { shell } = require("electron");
const copilotUsage = require("./copilot-usage");
const geminiQuota = require("./gemini-quota");
const calendarSources = require("./calendar-sources");
const homeLayout = require("./home-layout");

// config() / commit(next): read and save main.js's config; settingsWindow() / mainWindow(): the windows or null;
// copilot(): the Copilot usage store once the app is ready; calendarState(): the last calendar poll
function register({ ipcMain, tr, send, config, commit, settingsWindow, mainWindow, copilot, sendCopilotUsage, applyServices, calendarState }) {
  const fromSettings = event => event.sender === settingsWindow()?.webContents;

  ipcMain.handle("settings:copilotTokenPage", event => {
    if (fromSettings(event)) return shell.openExternal(copilotUsage.TOKEN_PAGE);
  });
  ipcMain.handle("settings:copilotUsage", async (event, action, token) => {
    const store = copilot();
    if (!fromSettings(event) || !store) return null;
    let result;
    switch (action) {
      case "connect": result = await store.connect(token); break;
      case "refresh": result = await store.refresh(true); break;
      case "disconnect": result = store.disconnect(); break;
      default: return null;
    }
    if (result && !result.error) sendCopilotUsage();
    return result ?? store.view();
  });
  ipcMain.handle("settings:openGeminiUsage", event => {
    if (fromSettings(event)) return shell.openExternal(geminiQuota.URL);
  });
  ipcMain.handle("settings:openGeminiExtension", event => {
    if (fromSettings(event)) return shell.openExternal(geminiQuota.EXTENSION_URL);
  });
  ipcMain.handle("settings:importGeminiUsage", (event, text) => {
    if (!fromSettings(event)) return null;
    const data = text === null ? null : geminiQuota.parse(text);
    if (text !== null && !data) return null;
    const next = { ...config() };
    if (data) next.geminiUsage = data;
    else delete next.geminiUsage;
    commit(next);
    send("aiUsageChanged");
    return { at: data?.at ?? null };
  });
  ipcMain.handle("settings:saveCalendarSources", (_, value) => {
    const list = calendarSources.sourceList(value);
    if (!list) throw new Error(tr("Enter a name and a different valid calendar link for each source."));
    const next = { ...config(), calendarSources: list };
    delete next.calendarIcsUrl;
    commit(next);
    applyServices();
    return { sources: list, state: calendarState() };
  });
  ipcMain.handle("homeLayout:save", (event, value) => {
    if (event.sender !== mainWindow()?.webContents) throw new Error(tr("Invalid home layout."));
    if (!homeLayout.valid(value)) throw new Error(tr("Invalid home layout."));
    commit({ ...config(), homeLayout: value });
    send("homeLayout", value);
    return value;
  });
}

module.exports = { register };
