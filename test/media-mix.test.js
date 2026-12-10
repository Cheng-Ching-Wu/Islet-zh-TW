const test = require("node:test");
const assert = require("node:assert");
const mix = require("../src/media-mix");

const view = (media, more = {}) => ({ status: "connected", media, commands: null, ...more });
const song = { title: "Song", artist: "Band", player: "YouTube", playing: true, position: 12, duration: 200, volume: 0.5 };

test("an iPhone track takes the card's shape, without seeking or a cover", () => {
  const t = mix.fromIphone(view(song), 1000);
  assert.strictEqual(t.source, "iphone");
  assert.strictEqual(t.sourceName, "iPhone · YouTube");
  assert.deepStrictEqual([t.active, t.title, t.artist, t.playing, t.position, t.duration, t.updated, t.art, t.volume], [true, "Song", "Band", true, 12, 200, 1000, null, 0.5]);
  assert.deepStrictEqual(t.controls, { toggle: true, next: true, prev: true, seek: false });
  // the app said what it takes: the rest are greyed out
  assert.deepStrictEqual(mix.fromIphone(view(song, { commands: ["toggle"] })).controls, { toggle: true, next: false, prev: false, seek: false });
  assert.strictEqual(mix.fromIphone(view({ ...song, player: "" })).sourceName, "iPhone");
  // nothing to show: not connected, nothing played yet, or no title
  assert.strictEqual(mix.fromIphone(view(song, { status: "away" })), null);
  assert.strictEqual(mix.fromIphone(view(null)), null);
  assert.strictEqual(mix.fromIphone(view({ ...song, title: "" })), null);
  assert.strictEqual(mix.fromIphone(null), null);
});

test("the card shows what plays, and the computer when both play or both are paused", () => {
  const pc = { active: true, source: "Spotify.exe", playing: true, preferred: "", sources: ["Spotify.exe"] };
  const paused = { ...pc, playing: false }, idle = { active: false, preferred: "", sources: [] };
  const phone = mix.fromIphone(view(song)), phonePaused = mix.fromIphone(view({ ...song, playing: false }));
  assert.strictEqual(mix.pick(pc, phone), pc);
  assert.strictEqual(mix.pick(paused, phonePaused), paused);
  assert.strictEqual(mix.pick(paused, phone).source, "iphone");
  assert.strictEqual(mix.pick(idle, phonePaused).source, "iphone");
  assert.deepStrictEqual(mix.pick(paused, phone).sources, ["Spotify.exe"]); // the settings' player list stays the computer's
  assert.strictEqual(mix.pick(pc, null), pc);
  assert.strictEqual(mix.pick(null, phone).source, "iphone");
  assert.strictEqual(mix.pick(null, null), null);
});

test("the volume slider steps the iPhone up or down", () => {
  assert.strictEqual(mix.volumeStep(0.05), "volup");
  assert.strictEqual(mix.volumeStep(-0.2), "voldown");
  assert.strictEqual(mix.volumeStep(0), null);
});
