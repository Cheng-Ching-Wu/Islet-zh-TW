// zh-TW fork: when the notch steps aside (Settings -> Appearance). Each case has its own switch:
//   hideInFullscreen  : a fullscreen app (game, video) is in front
//   hideWhileSnipping : the Snipping Tool's overlay is picking an area (Win+Shift+S); off keeps the notch in the shot
//   hideApps          : one of these apps is in front, fullscreen or not ("obs64, zoom")
// `system` is the last line from system.ps1: { fullscreen, snip, app }.

const MAX_APPS = 20;

// "OBS64.exe, Zoom、 teams" -> ["obs64", "zoom", "teams"]: process names as Task Manager's Details tab shows them
function appList(value) {
  if (typeof value !== "string") return [];
  const names = value.split(/[,，、;；\s]+/).map(n => n.trim().toLowerCase().replace(/\.exe$/, "")).filter(n => /^[\w.\- ]{1,60}$/.test(n));
  return [...new Set(names)].slice(0, MAX_APPS);
}

// the form's text, tidied for config.json
const cleanApps = value => appList(value).join(", ");

function shouldHide(system, config) {
  if (!system) return false;
  if (system.fullscreen && config.hideInFullscreen) return true;
  if (system.snip && config.hideWhileSnipping) return true;
  const app = typeof system.app === "string" ? system.app.toLowerCase() : "";
  return !!app && appList(config.hideApps).includes(app);
}

module.exports = { appList, cleanApps, shouldHide, MAX_APPS };
