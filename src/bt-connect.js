// Bluetooth connect / disconnect pop-ups. bt-connect.ps1 (inside helpers.ps1) prints the connected device
// names whenever they change; this turns that into events.

// one line of output -> sorted list of names, or null for junk
function parseLine(line) {
  let raw;
  try { raw = JSON.parse(String(line).trim()); } catch { return null; }
  if (raw === null) return [];
  return [...new Set([].concat(raw).filter(n => typeof n === "string" && n.trim()).map(n => n.trim().slice(0, 60)))].sort();
}

// what changed between two lists; the first list (prev null) is only a baseline
function diff(prev, next) {
  if (!prev) return { connected: [], disconnected: [] };
  return { connected: next.filter(n => !prev.includes(n)), disconnected: prev.filter(n => !next.includes(n)) };
}

// One watcher per run of helpers.ps1: line() takes each list, and reset() makes the next list a fresh
// baseline, because devices that came or went while the helper was stopped are not news.
function watcher(onEvent) {
  let prev = null;
  return {
    line(l) {
      const list = parseLine(l);
      if (!list) return;
      const { connected, disconnected } = diff(prev, list);
      prev = list;
      for (const name of connected) onEvent({ type: "connected", name });
      for (const name of disconnected) onEvent({ type: "disconnected", name });
    },
    reset() { prev = null; },
  };
}

module.exports = { watcher, parseLine, diff };
