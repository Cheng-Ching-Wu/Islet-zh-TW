// zh-TW fork: the Home music card shows the computer's player or, when that isn't playing, what the
// iPhone plays (src/iphone.js). Something playing wins; when both play or both are paused, the computer does.

const SOURCE = "iphone";

// the iPhone tab's view -> a track in the shape media.ps1 gives the card, or null when there's nothing to show
function fromIphone(view, now = Date.now()) {
  const m = view?.status === "connected" ? view.media : null;
  if (!m?.title) return null;
  const can = name => !Array.isArray(view.commands) || view.commands.includes(name);
  return {
    active: true, source: SOURCE, sourceName: m.player ? `iPhone · ${m.player}` : "iPhone",
    title: m.title, artist: m.artist || "", album: m.album || "",
    playing: !!m.playing, position: m.position || 0, duration: m.duration || 0, updated: now, art: null,
    controls: { toggle: can("toggle"), next: can("next"), prev: can("prev"), seek: false },
    volume: Number.isFinite(m.volume) ? m.volume : null,
  };
}

// pc: the last media.ps1 line (active or not); phone: fromIphone()
function pick(pc, phone) {
  if (!phone) return pc;
  if (pc?.active && (pc.playing || !phone.playing)) return pc;
  return { ...phone, preferred: pc?.preferred ?? "", sources: pc?.sources || [] };
}

// the card's volume slider and wheel on an iPhone track: a step up or down, as iOS takes it
const volumeStep = delta => (delta > 0 ? "volup" : delta < 0 ? "voldown" : null);

module.exports = { SOURCE, fromIphone, pick, volumeStep };
