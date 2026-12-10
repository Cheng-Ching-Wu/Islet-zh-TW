// zh-TW fork: charging edge styles (renderer/charge-edge.js)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { checkConfig } = require("../src/config-check");

const SRC = fs.readFileSync(path.join(__dirname, "../renderer/charge-edge.js"), "utf8");

// a stand-in DOM: just what charge-edge.js touches
function load() {
  const classes = el => {
    const set = new Set();
    return {
      add: (...c) => { c.forEach(x => set.add(x)); el.changed?.(); },
      remove: (...c) => { c.forEach(x => set.delete(x)); el.changed?.(); },
      contains: c => set.has(c),
    };
  };
  const node = tag => {
    const el = { tag, attrs: {}, kids: [], dataset: {} };
    el.classList = classes(el);
    el.setAttribute = (k, v) => { el.attrs[k] = String(v); if (k === "class") v.split(" ").forEach(c => el.classList.add(c)); };
    el.append = (...k) => el.kids.push(...k);
    el.querySelectorAll = sel => { const out = []; const walk = n => n.kids.forEach(k => { if (k.tag === sel) out.push(k); walk(k); }); walk(el); return out; };
    el.getBoundingClientRect = () => ({});
    return el;
  };
  const notch = node("div");
  notch.clientWidth = 640; notch.clientHeight = 150;
  let observer;
  const timers = [];
  const window = {};
  vm.runInNewContext(SRC, {
    window,
    document: { getElementById: () => notch, createElementNS: (_, tag) => node(tag) },
    getComputedStyle: () => ({ borderTopLeftRadius: "28px", borderBottomLeftRadius: "28px" }),
    MutationObserver: class { constructor(cb) { observer = cb; } observe() {} },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
  });
  notch.changed = () => observer?.();
  return { ce: window.ChargeEdge, notch, timers, svg: () => notch.kids[0] };
}

test("the tail layers overlap and all end at the head", () => {
  const { ce } = load();
  const layers = ce.layers();
  assert.strictEqual(layers.length, ce.LAYERS);
  for (const [width, dash] of layers) {
    const [empty, start, len, gap] = dash.split(" ").map(Number);
    assert.strictEqual(empty, 0);
    assert.ok(Math.abs(start + len - ce.TAIL) < 0.01, dash); // ends at the head
    assert.ok(Math.abs(start + len + gap - 100) < 0.01, dash); // one dash per lap
    assert.ok(width > 0);
  }
  // each layer starts further forward and is wider than the one behind it
  for (let i = 1; i < layers.length; i++) {
    assert.ok(Number(layers[i][1].split(" ")[1]) > Number(layers[i - 1][1].split(" ")[1]));
    assert.ok(layers[i][0] > layers[i - 1][0]);
  }
});

test("the outline sits inside the edge and clamps the corner radius", () => {
  const { ce } = load();
  assert.strictEqual(ce.outlinePath(640, 150, 28, 28),
    "M28 2H612A26 26 0 0 1 638 28V122A26 26 0 0 1 612 148H28A26 26 0 0 1 2 122V28A26 26 0 0 1 28 2Z");
  // a 30px pill with a 999px radius: corners become half the height
  assert.match(ce.outlinePath(150, 30, 999, 999), /^M15 2H135A13 13 0 0 1 148 15V15/);
  // square top, round bottom
  assert.match(ce.outlinePath(400, 62, 0, 22), /^M2 2H398A0 0 0 0 1 398 2V40A20 20/);
});

test("stream runs the electron when plugged in, then settles and stops", () => {
  const { ce, notch, timers, svg } = load();
  ce.set("stream");
  assert.strictEqual(notch.dataset.chargeEdge, "stream");
  assert.strictEqual(svg().classList.contains("go"), false); // not charging yet
  notch.classList.add("charging");
  assert.strictEqual(svg().classList.contains("go"), true);
  assert.strictEqual(svg().querySelectorAll("path").length, ce.LAYERS + 2); // rail + tail + head
  assert.ok(svg().querySelectorAll("path").every(p => p.attrs.d.startsWith("M")));
  timers.at(-1).fn(); // run over: fade out
  assert.strictEqual(svg().classList.contains("settled"), true);
  timers.at(-1).fn(); // faded: stop the animation
  assert.strictEqual(svg().classList.contains("go"), false);
  notch.classList.remove("charging");
  assert.strictEqual(svg().classList.contains("settled"), false);
});

test("flow keeps the electron running for as long as the charger is in", () => {
  const { ce, notch, timers, svg } = load();
  ce.set("flow");
  assert.strictEqual(notch.dataset.chargeEdge, "flow");
  notch.classList.add("charging");
  assert.strictEqual(svg().classList.contains("go"), true);
  assert.strictEqual(timers.length, 0); // nothing scheduled to stop it
  ce.set("stream"); // switching to the timed style starts over and schedules the fade
  assert.strictEqual(svg().classList.contains("go"), true);
  assert.strictEqual(timers.length, 1);
  notch.classList.remove("charging");
  assert.strictEqual(svg().classList.contains("go"), false);
});

test("other styles never run the stream, and unknown ones fall back to the glow", () => {
  const { ce, notch, svg } = load();
  ce.set("off");
  notch.classList.add("charging");
  assert.strictEqual(svg().classList.contains("go"), false);
  ce.set("nonsense");
  assert.strictEqual(notch.dataset.chargeEdge, "glow");
  ce.set("stream"); // switched on while plugged in: shows once
  assert.strictEqual(svg().classList.contains("go"), true);
});

test("config accepts the four charging edge styles only", () => {
  const defaults = { chargeEdge: "glow" };
  for (const v of ["glow", "stream", "flow", "off"]) assert.strictEqual(checkConfig({ chargeEdge: v }, defaults).config.chargeEdge, v);
  const bad = checkConfig({ chargeEdge: "rainbow" }, defaults);
  assert.strictEqual(bad.config.chargeEdge, "glow");
  assert.deepStrictEqual(bad.invalid, ["chargeEdge"]);
});
