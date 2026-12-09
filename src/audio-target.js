// Which process's audio to capture for the player on show. Windows names a player by its
// app id, not a process, so each id needs a deliberate mapping. An unknown one gives ""
// (a flat wave) rather than a guess that could capture some other app's sound.
const KNOWN = [
  [/spotify/i, "Spotify"],
  [/^chrome$|^chrome\.exe$/i, "chrome"],
  [/^msedge$|^msedge\.exe$|^microsoft\.?edge/i, "msedge"],
  [/^brave$|^brave\.exe$/i, "brave"],
  [/^opera$|^opera\.exe$/i, "opera"],
  [/^308046B0AF4A39CB$|^firefox(\.exe)?$/i, "firefox"], // Firefox's installed app id
  [/^AppleInc\.AppleMusicWin_/i, "AppleMusic"],
  [/^Microsoft\.ZuneMusic_/i, "Microsoft.Media.Player"],
];

function audioTarget(source) {
  if (typeof source !== "string" || !source) return "";
  const known = KNOWN.find(([id]) => id.test(source));
  if (known) return known[1];
  // desktop players are usually named by their exe: "vlc.exe", or a full path to it
  const exe = source.match(/(?:^|[\\/])([\w.-]+)\.exe$/i);
  return exe ? exe[1] : "";
}

const PLAYER_NAMES = new Map([
  ["Spotify", "Spotify"], ["AppleMusic", "Apple Music"], ["chrome", "Chrome"],
  ["msedge", "Microsoft Edge"], ["firefox", "Firefox"], ["brave", "Brave"],
  ["opera", "Opera"], ["vlc", "VLC"], ["Microsoft.Media.Player", "Media Player"],
]);

function mediaSourceName(source) {
  const target = audioTarget(source);
  return PLAYER_NAMES.get(target) || target;
}

function validMediaSource(source) {
  return typeof source === "string" && source.length <= 1024 && source.trim() === source && !/[\x00-\x1f\x7f]/.test(source);
}

function mediaSources(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter(source => source && validMediaSource(source)))].slice(0, 64)
    .map(id => ({ id, name: mediaSourceName(id) || id })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function mediaCommand(track, command, source, seconds = 0) {
  if (!track?.active || !source || !validMediaSource(source) || source !== track.source) return null;
  if (!["toggle", "next", "prev", "seek"].includes(command) || track.controls?.[command] === false) return null;
  if (command === "seek" && (!Number.isFinite(seconds) || !(track.duration > 0))) return null;
  const arg = command === "seek" ? Math.max(0, Math.min(seconds, track.duration)) : 0;
  return [command, String(arg), Buffer.from(source, "utf8").toString("base64")];
}

module.exports = { audioTarget, mediaSourceName, mediaCommand, validMediaSource, mediaSources };
