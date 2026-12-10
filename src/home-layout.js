// Shared by the config reader, Settings, and the notch renderer.
(function (root) {
  const defaults = ["activity", "music", "status"];
  const labels = {
    activity: "AI activity", music: "Music player", status: "Time and battery",
    dashPanel: "Quick settings", phonePanel: "Phone drop", linksPanel: "Links",
    clockPanel: "World clock", clipPanel: "Clipboard", notesPanel: "Sticky notes",
    todayPanel: "Today", todoPanel: "To-do", timerPanel: "Timer and focus", shelfPanel: "File shelf",
    colorPanel: "Colour picker", sysPanel: "System", aiPanel: "AI coding",
    devPanel: "Dev: git, ports, snippets", settings: "Settings",
  };
  const valid = value => Array.isArray(value) && value.length === defaults.length
    && defaults.every((_, i) => typeof value[i] === "string" && (value[i] === "" || Object.hasOwn(labels, value[i])))
    && new Set(value.filter(Boolean)).size === value.filter(Boolean).length;

  function replace(layout, slot, id) {
    const next = [...layout], other = id ? next.indexOf(id) : -1;
    if (other !== -1) next[other] = next[slot];
    next[slot] = id;
    return next;
  }
  const api = { defaults, labels, valid, replace };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.HomeLayout = api;
})(globalThis);
