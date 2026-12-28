// config.json can be edited by hand. Known settings with the wrong type or an impossible
// value fall back to their default, so nothing later trips over them; unknown keys stay.
const studio = require("./theme-studio");
const home = require("./home-layout");
const { sourceList } = require("./calendar-sources");
const { chromeProfile } = require("./gemini-quota");
const { validMediaSource } = require("./audio-target");
const bool = v => typeof v === "boolean";
const text = v => typeof v === "string";
const clock = v => text(v) && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const time = v => v === "" || clock(v);
const number = v => typeof v === "number" && Number.isFinite(v);
const USAGE_VISIBILITY_DEFAULTS = { showCodexUsage: true, showClaudeUsage: true, showGeminiUsage: true, showCopilotUsage: true };
const CHECKS = {
  ...Object.fromEntries(Object.keys(USAGE_VISIBILITY_DEFAULTS).map(key => [key, bool])),
  spotifyClientId: text, calendarIcsUrl: text, calendarSources: v => sourceList(v) !== null,
  homeLayout: home.valid, weatherCity: text, downloadsFolder: text,
  autoCheckUpdates: bool, dismissedUpdateVersion: v => text(v) && /^(?:\d+\.\d+\.\d+)?$/.test(v),
  geminiActivity: bool,
  geminiUsageProfile: v => v === "" || chromeProfile(v),
  mediaSource: validMediaSource,
  // the theme trims userName and customPet names a pets folder: a number or object there broke startup (#200)
  userName: text, customPet: text,
  hideApps: v => text(v) && v.length <= 2000,
  displayId: v => v === null || number(v),
  notifications: bool, githubNotify: bool, githubLive: bool, hideInFullscreen: bool, hideWhileSnipping: bool, lyrics: bool, dnd: bool, clipboardHistory: bool, volumeHud: bool, focusDnd: bool, universalSearch: bool,
  idleHide: bool, hideWindowsBanners: bool, screenshotShelf: bool, agentUpdates: bool, codexAlerts: bool, claudeAlerts: bool, codexServerUsage: bool, powerAnim: bool, pet: bool, stickySnap: bool, iphone: bool,
  permissionWaitSeconds: v => number(v) && v >= 0 && v <= 24,
  rainAlert: bool, todoReminders: bool, todoRemindMinutes: v => Number.isInteger(v) && v >= 0 && v <= 1440, todoRemindTime: clock,
  dndFrom: time, dndTo: time, dndSkipUntil: number,
  weatherUnit: v => v === "C" || v === "F",
  size: v => ["compact", "normal", "large"].includes(v),
  accent: v => v === "album" || (text(v) && /^#[0-9a-f]{6}$/i.test(v)),
  powerAnimStyle: v => v === "cinematic" || v === "subtle",
  chargeEdge: v => ["glow", "stream", "off"].includes(v),
  language: v => require("./i18n").LANGS.includes(v),
  themeBase: v => Object.hasOwn(studio.THEMES, v), pillShape: v => Object.hasOwn(studio.SHAPES, v), motion: v => Object.hasOwn(studio.MOTIONS, v),
};

// returns the settings to use and the names of the fields that were rejected
function checkConfig(saved, defaults) {
  const config = { ...defaults, ...saved }, invalid = [];
  for (const [key, ok] of Object.entries(CHECKS)) {
    if (key in saved && !ok(saved[key])) { config[key] = defaults[key]; invalid.push(key); }
  }
  return { config, invalid };
}

module.exports = { checkConfig, clock, USAGE_VISIBILITY_DEFAULTS };
