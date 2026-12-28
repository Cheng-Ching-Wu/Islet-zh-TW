const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("node:events");
const { stickyHost } = require("../src/sticky-host");

// a fake Electron window: window.open() in the page asks the handler, as Chromium does
function fakes({ stuck = false } = {}) {
  const made = [];
  class BrowserWindow {
    constructor(o) {
      this.options = o; this.dead = false; made.push(this);
      const wc = this.webContents = new EventEmitter();
      wc.setWindowOpenHandler = fn => { this.handler = fn; };
      wc.executeJavaScript = async code => {
        if (stuck) return new Promise(() => {});
        const [, url, frameName] = /window\.open\((".*?"), "(.*?)"\)/.exec(code);
        const r = this.handler({ url: JSON.parse(url), frameName });
        if (r.action === "allow") r.createWindow(r.overrideBrowserWindowOptions);
      };
    }
    loadFile() { return Promise.resolve(); }
    isDestroyed() { return this.dead; }
    destroy() { this.dead = true; }
  }
  return { BrowserWindow, made };
}
const PAGE = __filename;
const quiet = t => t.mock.method(console, "warn", () => {});

test("sticky host: notes are opened from one hidden page", async () => {
  const { BrowserWindow, made } = fakes(), got = [];
  const host = stickyHost({ BrowserWindow, onLost() {} });
  const ask = n => host.open(PAGE, { options: () => ({ n }), attach: w => got.push(w.options.n) });
  assert.deepStrictEqual(await Promise.all([ask(1), ask(2)]), [true, true]);
  assert.deepStrictEqual(got, [1, 2]);
  assert.strictEqual(made.length, 3, "one host and two notes");
  assert.strictEqual(made[0].options.show, false);
});

test("sticky host: a window nobody asked for, or no longer wanted, isn't opened", async () => {
  const { BrowserWindow, made } = fakes();
  const host = stickyHost({ BrowserWindow, onLost() {} });
  assert.strictEqual(await host.open(PAGE, { options: () => null, attach: () => assert.fail("opened") }), true);
  assert.deepStrictEqual(made[0].handler({ url: "x", frameName: "note-1" }), { action: "deny" });
  assert.strictEqual(made.length, 1);
});

test("sticky host: a crash is reported, and three within a minute stop the sharing for a while", async t => {
  quiet(t);
  let now = 0, lost = 0;
  const { BrowserWindow, made } = fakes();
  const host = stickyHost({ BrowserWindow, onLost: () => lost++, now: () => now });
  for (let i = 0; i < 3; i++) {
    assert.ok(host.usable());
    await host.open(PAGE, { options: () => ({}), attach() {} });
    const page = made.filter(w => w.handler).at(-1);
    page.webContents.emit("render-process-gone", {}, { reason: "crashed" });
    assert.ok(page.dead);
  }
  assert.strictEqual(lost, 3);
  assert.strictEqual(host.usable(), false);
  now = 60001;
  assert.ok(host.usable());
});

test("sticky host: a crash while a note is opening doesn't leave it waiting", { timeout: 5000 }, async t => {
  quiet(t);
  const { BrowserWindow, made } = fakes({ stuck: true });
  const host = stickyHost({ BrowserWindow, onLost() {} });
  const opened = host.open(PAGE, { options: () => ({}), attach() {} });
  await new Promise(setImmediate);
  made[0].webContents.emit("render-process-gone", {}, { reason: "crashed" });
  assert.strictEqual(await opened, false, "the caller opens it on its own");
});

test("sticky host: release closes the hidden page", async () => {
  const { BrowserWindow, made } = fakes();
  const host = stickyHost({ BrowserWindow, onLost() {} });
  await host.open(PAGE, { options: () => ({}), attach() {} });
  host.release();
  assert.ok(made[0].dead);
});
