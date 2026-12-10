const test = require("node:test");
const assert = require("node:assert");
const { lowBatterySteps, timeLeft, warningText } = require("../renderer/battery");

// feeds levels (in %) one by one, like levelchange events, and returns the steps that warned
function run(levels, charging = false, warned = new Set()) {
  const out = [];
  for (const p of levels) out.push(...lowBatterySteps(p / 100, charging, warned));
  return out;
}

test("battery: separate warnings at 20, 10 and 5 on the way down", () => {
  assert.deepStrictEqual(run([30, 25, 21, 20, 19, 15, 11, 10, 9, 6, 5, 4, 1]), [20, 10, 5]);
});

test("battery: nothing above 20%", () => {
  assert.deepStrictEqual(run([100, 50, 26, 25, 21]), []);
});

test("battery: each shows once per discharge, even when the level wobbles", () => {
  assert.deepStrictEqual(run([20, 21, 20, 19, 20, 10, 11, 10]), [20, 10]);
});

test("battery: no warning while charging", () => {
  assert.deepStrictEqual(run([20, 10, 5], true), []);
});

test("battery: going back above 25% arms every warning again", () => {
  const warned = new Set();
  assert.deepStrictEqual(run([20, 10], false, warned), [20, 10]);
  assert.deepStrictEqual(run([26], true, warned), []);
  assert.deepStrictEqual(run([20, 10], false, warned), [20, 10]);
});

test("battery: time left only when Windows knows it", () => {
  assert.strictEqual(timeLeft(Infinity), "");
  assert.strictEqual(timeLeft(0), "");
  assert.strictEqual(timeLeft(45 * 60), "45m");
  assert.strictEqual(timeLeft(70 * 60), "1h 10m");
});

test("battery: pop-up text, with and without the time left", () => {
  assert.deepStrictEqual(warningText(0.2, Infinity), { title: "Battery low", body: "20% left. Plug in soon." });
  assert.deepStrictEqual(warningText(0.1, 30 * 60), { title: "Battery low", body: "10% left, about 30m. Plug in soon." });
});
