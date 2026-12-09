const test = require("node:test");
const assert = require("node:assert");
const { checkConfig, USAGE_VISIBILITY_DEFAULTS } = require("../src/config-check");

const DEFAULTS = { userName: "", customPet: "" };

test("a userName that isn't text falls back to the default and is reported (#200)", () => {
  for (const bad of [42, true, ["a"], { a: 1 }, null]) {
    const { config, invalid } = checkConfig({ userName: bad, customPet: bad }, DEFAULTS);
    assert.strictEqual(config.userName, "");
    assert.strictEqual(config.customPet, "");
    assert.deepStrictEqual(invalid.sort(), ["customPet", "userName"]);
  }
});

test("a text userName is kept", () => {
  const { config, invalid } = checkConfig({ userName: "Gopi", customPet: "clawd" }, DEFAULTS);
  assert.strictEqual(config.userName, "Gopi");
  assert.strictEqual(config.customPet, "clawd");
  assert.deepStrictEqual(invalid, []);
});

test("AI usage cards default to visible and can all be disabled", () => {
  const defaults = USAGE_VISIBILITY_DEFAULTS;
  assert.deepStrictEqual(checkConfig({}, defaults).config, defaults);
  assert.ok(Object.values(defaults).every(visible => visible === true));
  const hidden = Object.fromEntries(Object.keys(defaults).map(key => [key, false]));
  assert.deepStrictEqual(checkConfig(hidden, defaults), { config: hidden, invalid: [] });
  const { config, invalid } = checkConfig({ showClaudeUsage: false, showCopilotUsage: "false" }, defaults);
  assert.deepStrictEqual(config, { ...defaults, showClaudeUsage: false });
  assert.deepStrictEqual(invalid, ["showCopilotUsage"]);
});
