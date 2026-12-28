const test = require("node:test");
const assert = require("node:assert");
const bt = require("../src/bt-connect");

test("bt: lines parse to sorted unique names, junk is null", () => {
  assert.deepStrictEqual(bt.parseLine('["Buds","Mouse","Buds"]'), ["Buds", "Mouse"]);
  assert.deepStrictEqual(bt.parseLine('"Buds"'), ["Buds"]);
  assert.deepStrictEqual(bt.parseLine("[]"), []);
  assert.deepStrictEqual(bt.parseLine("null"), []);
  assert.deepStrictEqual(bt.parseLine('[1," ",null,"X"]'), ["X"]);
  assert.strictEqual(bt.parseLine("WARNING: blah"), null);
});

test("bt: the first list is a baseline, later ones report changes", () => {
  assert.deepStrictEqual(bt.diff(null, ["Buds"]), { connected: [], disconnected: [] });
  assert.deepStrictEqual(bt.diff(["Buds"], ["Mouse"]), { connected: ["Mouse"], disconnected: ["Buds"] });
  assert.deepStrictEqual(bt.diff(["Buds"], ["Buds"]), { connected: [], disconnected: [] });
});

test("bt: a watcher reports changes between lists and ignores junk and repeats", () => {
  const events = [], w = bt.watcher(e => events.push(e));
  for (const l of ["[]", '["தமிழ்"]', "WARNING: blah", '["தமிழ்"]', '["தமிழ்","Mouse"]', '["Mouse"]']) w.line(l);
  assert.deepStrictEqual(events, [
    { type: "connected", name: "தமிழ்" }, { type: "connected", name: "Mouse" }, { type: "disconnected", name: "தமிழ்" },
  ]);
});

test("bt: after a helper restart the first list is a baseline again", () => {
  const events = [], w = bt.watcher(e => events.push(e));
  w.line('["Buds"]'); w.reset(); w.line('["Mouse"]');
  assert.deepStrictEqual(events, []);
  w.line('["Mouse","Buds"]');
  assert.deepStrictEqual(events, [{ type: "connected", name: "Buds" }]);
});

test("bt: the watcher runs inside helpers.ps1, not in a PowerShell of its own", () => {
  const read = f => require("fs").readFileSync(require("path").join(__dirname, "..", "src", f), "utf8");
  assert.match(read("helpers.ps1"), /bt-connect\.ps1"\) \| ForEach-Object \{ \[Console\]::Out\.WriteLine\("B \$_"\)/);
  assert.match(read("main.js"), /startsWith\("B "\)\) btWatch\.line/);
  assert.doesNotMatch(read("bt-connect.js"), /spawn/);
});
