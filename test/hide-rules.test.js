const test = require("node:test");
const assert = require("node:assert");
const { appList, cleanApps, shouldHide, MAX_APPS } = require("../src/hide-rules");

test("the app list takes Task Manager names in any case, with or without .exe, split by commas or spaces", () => {
  assert.deepStrictEqual(appList("OBS64.exe, Zoom、teams；  vlc ,zoom"), ["obs64", "zoom", "teams", "vlc"]);
  assert.deepStrictEqual(appList(""), []);
  assert.deepStrictEqual(appList(null), []);
  assert.deepStrictEqual(appList("a/b, <x>, ok"), ["ok"]);                      // not a process name
  assert.strictEqual(appList(Array.from({ length: 40 }, (_, i) => "app" + i).join(",")).length, MAX_APPS);
  assert.strictEqual(cleanApps(" OBS64.exe,zoom "), "obs64, zoom");
});

test("each case hides the notch only with its own setting on", () => {
  const all = { hideInFullscreen: true, hideWhileSnipping: true, hideApps: "obs64, zoom" };
  const none = { hideInFullscreen: false, hideWhileSnipping: false, hideApps: "" };
  const game = { fullscreen: true, snip: false, app: "game" };
  const snipping = { fullscreen: false, snip: true, app: "snippingtool" };
  const obs = { fullscreen: false, snip: false, app: "obs64" };
  const code = { fullscreen: false, snip: false, app: "code" };
  for (const s of [game, snipping, obs]) {
    assert.strictEqual(shouldHide(s, all), true);
    assert.strictEqual(shouldHide(s, none), false);
  }
  assert.strictEqual(shouldHide(code, all), false);
  // the defaults: fullscreen apps hide it, the Snipping Tool doesn't
  const defaults = { hideInFullscreen: true, hideWhileSnipping: false, hideApps: "" };
  assert.strictEqual(shouldHide(game, defaults), true);
  assert.strictEqual(shouldHide(snipping, defaults), false);
  assert.strictEqual(shouldHide(null, all), false);                               // the helper hasn't spoken yet
});
