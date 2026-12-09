const test = require("node:test");
const assert = require("node:assert/strict");
const home = require("../src/home-layout");
const { checkConfig } = require("../src/config-check");

test("replacing a column can select any dashboard tool without changing its neighbors", () => {
  for (const id of Object.keys(home.labels).filter(id => !home.defaults.includes(id))) {
    const layout = home.replace(home.defaults, 1, id);
    assert.deepEqual(layout, ["activity", id, "status"]);
    assert.equal(home.valid(layout), true);
  }
  assert.deepEqual(home.defaults, ["activity", "music", "status"]);
});

test("moving a block already on the home swaps it, and multiple columns can be hidden", () => {
  assert.deepEqual(home.replace(home.defaults, 0, "status"), ["status", "music", "activity"]);
  assert.equal(home.valid(["", "music", ""]), true);
});

test("config rejects unknown, duplicate or non-string blocks", () => {
  for (const homeLayout of [["wrong", "music", "status"], ["music", "music", ""], [["music"], "", ""]]) {
    const { config, invalid } = checkConfig({ homeLayout }, { homeLayout: home.defaults });
    assert.deepEqual(config.homeLayout, home.defaults);
    assert.deepEqual(invalid, ["homeLayout"]);
  }
});
