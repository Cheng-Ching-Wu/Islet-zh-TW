const test = require("node:test");
const assert = require("node:assert");
const { next } = require("../src/pomodoro");

test("starts with a 25 minute focus", () => {
  assert.deepStrictEqual(next(null), { phase: "focus", round: 1, min: 25, label: "Focus 1/4" });
});

test("a short break follows focus rounds 1-3, a long one follows round 4", () => {
  assert.strictEqual(next({ phase: "focus", round: 1 }).min, 5);
  assert.strictEqual(next({ phase: "focus", round: 3 }).label, "Break");
  const long = next({ phase: "focus", round: 4 });
  assert.strictEqual(long.min, 15);
  assert.strictEqual(long.label, "Long break");
});

test("a break leads to the next focus round, wrapping after round 4", () => {
  assert.strictEqual(next({ phase: "break", round: 1 }).label, "Focus 2/4");
  assert.deepStrictEqual(next({ phase: "break", round: 4 }), { phase: "focus", round: 1, min: 25, label: "Focus 1/4" });
});

test("Do Not Disturb follows the focus phase only when the setting is on", () => {
  const { wantsDnd } = require("../src/pomodoro");
  assert.strictEqual(wantsDnd({ phase: "focus", round: 1 }, true), true);
  assert.strictEqual(wantsDnd({ phase: "break", round: 1 }, true), false);
  assert.strictEqual(wantsDnd({ phase: "focus", round: 1 }, false), false);
  assert.strictEqual(wantsDnd(null, true), false);
});

{
const { step, create } = require("../renderer/timer-wheel");
function wheel({ left = 0, blocked = false } = {}) {
  const s = { shown: [], started: [], pending: null, blocked };
  s.turn = create({ remaining: () => left, blocked: () => s.blocked, show: m => s.shown.push(m), start: m => s.started.push(m), setTimer: fn => { s.pending = fn; return 1; }, clearTimer: () => { s.pending = null; } });
  return s;
}
test("timer wheel: steps of 1, 5 and 15 minutes, the same way up and down", () => {
  const up = [0]; while (up.at(-1) < 180) up.push(step(up.at(-1), true));
  const down = [180]; while (down.at(-1) > 0) down.push(step(down.at(-1), false));
  assert.deepStrictEqual(up.slice(9, 13), [9, 10, 15, 20]);
  assert.ok(up.includes(60) && up.includes(75));
  assert.deepStrictEqual(down.reverse(), up);
  assert.deepStrictEqual([step(180, true), step(0, false), step(23, true), step(23, false)], [180, 0, 25, 20]);
});
test("timer wheel: starts once, after the last notch", () => {
  const s = wheel();
  s.turn(-100); s.turn(-100); s.turn(-100); s.turn(100);
  assert.deepStrictEqual([s.shown, s.started], [[1, 2, 3, 2], []]);
  s.pending();
  assert.deepStrictEqual([s.shown.at(-1), s.started], [null, [2]]);
});
test("timer wheel: small touchpad moves add up to one step", () => {
  const s = wheel();
  for (let i = 0; i < 9; i++) s.turn(-10);
  assert.deepStrictEqual(s.shown, [1, 2]);
});
test("timer wheel: down to 0 cancels a running timer; back where it began changes nothing; a Pomodoro is left alone", () => {
  const cancel = wheel({ left: 1 }); cancel.turn(100); cancel.pending();
  assert.deepStrictEqual(cancel.started, [0]);
  const same = wheel({ left: 8 }); same.turn(-100); same.turn(100); same.pending();
  assert.deepStrictEqual(same.started, []);
  const pomo = wheel({ blocked: true }); pomo.turn(-100);
  assert.deepStrictEqual([pomo.shown, pomo.pending], [[], null]);
  const late = wheel(); late.turn(-100); late.blocked = true; late.pending(); // started from the tray meanwhile
  assert.deepStrictEqual(late.started, []);
});
}
