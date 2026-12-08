const test = require("node:test");
const assert = require("node:assert");
const { parse, formats, addRecent } = require("../renderer/colors");

test("colours parse short and long hex in any case", () => {
  assert.deepStrictEqual(parse("#0A84FF"), { r: 10, g: 132, b: 255 });
  assert.deepStrictEqual(parse("fff"), { r: 255, g: 255, b: 255 });
  assert.strictEqual(parse("#12345"), null);
  assert.strictEqual(parse("red"), null);
  assert.strictEqual(parse(undefined), null);
});

test("colours are written out as HEX, RGB and HSL", () => {
  assert.deepStrictEqual(formats("#FF0000"), { hex: "#ff0000", rgb: "rgb(255, 0, 0)", hsl: "hsl(0, 100%, 50%)" });
  assert.deepStrictEqual(formats("#808080"), { hex: "#808080", rgb: "rgb(128, 128, 128)", hsl: "hsl(0, 0%, 50%)" });
  assert.strictEqual(formats("#0a84ff").hsl, "hsl(210, 100%, 52%)");
  assert.strictEqual(formats("#ff00ff").hsl, "hsl(300, 100%, 50%)");
  assert.strictEqual(formats("nope"), null);
});

test("recent colours put the newest first without repeats", () => {
  assert.deepStrictEqual(addRecent(["#111111", "#222222"], "#222222"), ["#222222", "#111111"]);
  assert.deepStrictEqual(addRecent(["#ABC", "junk"], "#000000"), ["#000000", "#aabbcc"]);
  assert.deepStrictEqual(addRecent(null, "#000000"), ["#000000"]);
  assert.strictEqual(addRecent(Array.from({ length: 8 }, (_, i) => `#00000${i}`), "#ffffff").length, 8);
  assert.deepStrictEqual(addRecent(["#111111"], "nope"), ["#111111"]);
});

// ---- zh-TW fork: "Pick from screen" without EyeDropper (src/screen-picker.js) ----
{
  const sp = require("../src/screen-picker");
  test("screen picker: each display gets its own capture, by id or else in order", () => {
    const displays = [{ id: 5 }, { id: 1 }];
    const byId = sp.matchSources([{ display_id: "1", name: "b" }, { display_id: "5", name: "a" }], displays);
    assert.deepStrictEqual(byId.map(p => [p.display.id, p.source.name]), [[5, "a"], [1, "b"]]);
    const noIds = sp.matchSources([{ display_id: "", name: "x" }, { display_id: "", name: "y" }], displays);
    assert.deepStrictEqual(noIds.map(p => p.source.name), ["x", "y"]);
    assert.deepStrictEqual(sp.matchSources([{ display_id: "9", name: "z" }], displays), [], "a capture of an unknown display is not guessed");
  });
  test("screen picker: a point in the window maps to the capture's pixel, scaled and kept inside", () => {
    const bounds = { width: 1280, height: 720 }, size = { width: 2560, height: 1440 }; // a 200% screen
    assert.deepStrictEqual(sp.pointToPixel(10.5, 20.2, bounds, size), { px: 21, py: 40 });
    assert.deepStrictEqual(sp.pointToPixel(1280, 720, bounds, size), { px: 2559, py: 1439 });
    assert.deepStrictEqual(sp.pointToPixel(-3, -3, bounds, size), { px: 0, py: 0 });
  });
  test("screen picker: the pixel's colour is read from a BGRA bitmap", () => {
    // 2 x 1 pixels: (B,G,R,A) = (0x30,0x20,0x10,ff) and (0xcc,0xbb,0xaa,ff)
    const bmp = Buffer.from([0x30, 0x20, 0x10, 0xff, 0xcc, 0xbb, 0xaa, 0xff]);
    assert.strictEqual(sp.hexAt(bmp, 2, 0, 0), "#102030");
    assert.strictEqual(sp.hexAt(bmp, 2, 1, 0), "#aabbcc");
    assert.strictEqual(sp.hexAt(bmp, 2, 2, 0), null);
    assert.strictEqual(sp.hexAt(bmp, 2, 0, 1), null);
  });
}
