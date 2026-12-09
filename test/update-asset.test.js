const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path");
const { updateAsset } = require("../build/update-asset");
const { createHash } = require("node:crypto");
const { EventEmitter } = require("node:events");
const { create, portableRelease, PORTABLE_ASSET } = require("../src/app-updates");
const { verify } = require("../build/verify-update-artifacts");
const { checksums } = require("../scripts/checksums");
const repo = "Cheng-Ching-Wu/Islet-zh-TW";

test("auto-update gets its own copy of the installer, so updates aren't counted as downloads", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-rel-"));
  fs.writeFileSync(path.join(dir, "Islet-Setup-9.9.9.exe"), "EXE");
  fs.writeFileSync(path.join(dir, "Islet-Setup-9.9.9.exe.blockmap"), "MAP");
  fs.writeFileSync(path.join(dir, "latest.yml"), "version: 9.9.9\nfiles:\n  - url: Islet-Setup-9.9.9.exe\n    sha512: abc\n    size: 3\npath: Islet-Setup-9.9.9.exe\nsha512: abc\n");
  assert.strictEqual(updateAsset(dir, "9.9.9"), "Islet-Update-9.9.9.exe");
  assert.strictEqual(fs.readFileSync(path.join(dir, "Islet-Update-9.9.9.exe"), "utf8"), "EXE");
  assert.strictEqual(fs.readFileSync(path.join(dir, "Islet-Update-9.9.9.exe.blockmap"), "utf8"), "MAP");
  assert.ok(fs.existsSync(path.join(dir, "Islet-Setup-9.9.9.exe")), "the download stays");
  const yml = fs.readFileSync(path.join(dir, "latest.yml"), "utf8");
  assert.ok(!yml.includes("Islet-Setup"));
  assert.match(yml, /url: Islet-Update-9\.9\.9\.exe/);
  assert.match(yml, /path: Islet-Update-9\.9\.9\.exe/);
  assert.match(yml, /sha512: abc/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the release workflow publishes the update copy and the site counts only Islet-Setup", () => {
  const root = path.join(__dirname, "..");
  const wf = fs.readFileSync(path.join(root, ".github/workflows/release.yml"), "utf8");
  assert.match(wf, /node build\/update-asset\.js dist/);
  assert.match(wf, /Islet-Update-\$v\.exe/);
  for (const f of ["landing/stats.js", "landing/build-stats.js"]) {
    assert.match(fs.readFileSync(path.join(root, f), "utf8"), /startsWith\("Islet-Setup-"\)/, f);
  }
});

function service(overrides = {}) {
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: async () => ({ isUpdateAvailable: true, updateInfo: { version: "2.7.0", releaseNotes: "Changes" } }),
    downloadUpdate: async () => {},
    quitAndInstall() {},
  });
  const preferences = { automatic: true, dismissed: "" }, states = [], notices = [];
  const updates = create({
    mode: "installed", version: "2.6.23", repo, updater, preferences: () => preferences,
    saveDismissed: version => { preferences.dismissed = version; },
    publish: state => states.push(state), announce: version => notices.push(version),
    prepare: async () => {}, setQuitting() {}, openExternal() {}, log() {}, ...overrides,
  });
  return { updates, updater, preferences, states, notices };
}

test("installed update checks share the pending request and require an explicit download", async () => {
  const { updates, updater, preferences } = service();
  let calls = 0, done;
  updater.checkForUpdates = () => { calls++; return new Promise(resolve => { done = resolve; }); };
  preferences.automatic = false;
  assert.strictEqual((await updates.check(true)).phase, "idle");
  assert.strictEqual(calls, 0);
  const pending = updates.check();
  assert.strictEqual(updates.check(), pending);
  assert.strictEqual(calls, 1);
  assert.strictEqual(updates.view().phase, "checking");
  done({ isUpdateAvailable: true, updateInfo: { version: "2.7.0", releaseNotes: "Changes" } });
  assert.strictEqual((await pending).release.notes, "Changes");
  assert.strictEqual(updates.view().phase, "available");
  assert.strictEqual(updater.autoDownload, false);
  assert.strictEqual(updater.autoInstallOnAppQuit, false);
});

test("download progress reaches verified-ready and errors keep the update retryable", async () => {
  const { updates, updater, states } = service();
  await updates.check();
  updater.downloadUpdate = async () => { throw new Error("hash mismatch"); };
  assert.strictEqual((await updates.download()).error, "download");
  assert.strictEqual(updates.view().phase, "available");
  updater.downloadUpdate = async () => { updater.emit("download-progress", { percent: 48.9 }); };
  const ready = await updates.download();
  assert.ok(states.some(state => state.phase === "downloading" && state.percent === 48));
  assert.strictEqual(ready.phase, "ready");
  assert.strictEqual(ready.percent, 100);
  assert.strictEqual((await updates.check()).phase, "ready");
});

test("the installer is blocked by unsaved data and is launched only after saving succeeds", async () => {
  const calls = [];
  let failure = true;
  const { updates, updater } = service({
    prepare: async () => { calls.push("save"); if (failure) throw new Error("disk full"); },
    setQuitting: value => calls.push(value),
  });
  updater.quitAndInstall = (...args) => calls.push(args);
  await updates.check();
  await updates.download();
  assert.strictEqual((await updates.install()).error, "save");
  assert.deepStrictEqual(calls, ["save"]);
  failure = false;
  assert.strictEqual((await updates.install()).phase, "installing");
  assert.deepStrictEqual(calls, ["save", "save", true, [true, true]]);
  updater.emit("error", new Error("installer missing"));
  assert.strictEqual(updates.view().error, "install");
  assert.strictEqual(updates.view().phase, "ready");
  assert.strictEqual(calls.at(-1), false);
});

test("Later persists a version-specific dismissal and a newer release can notify again", async () => {
  const { updates, updater, preferences, notices } = service();
  preferences.dismissed = "2.7.0";
  await updates.check(true);
  assert.deepStrictEqual(notices, []);
  assert.strictEqual(updates.view().dismissed, true);
  updater.checkForUpdates = async () => ({ isUpdateAvailable: true, updateInfo: { version: "2.7.1" } });
  await updates.check(true);
  assert.deepStrictEqual(notices, ["2.7.1"]);
  assert.strictEqual(updates.later().dismissed, true);
  assert.strictEqual(preferences.dismissed, "2.7.1");
  assert.strictEqual(updates.view().phase, "available");
});

test("portable updates offer only the published asset and use a fixed release URL", async () => {
  const reply = {
    tag_name: "v2.7.0", draft: false, prerelease: false, body: "Notes",
    assets: [{ name: PORTABLE_ASSET, state: "uploaded", browser_download_url: "https://example.test/other.exe" }],
  };
  const requested = [];
  const fetchRelease = async url => {
    requested.push(url);
    return { ok: true, status: 200, json: async () => reply };
  };
  const opened = [];
  const { updates, updater } = service({ mode: "portable", fetchRelease, openExternal: url => opened.push(url) });
  updater.checkForUpdates = async () => { assert.fail("portable mode must not start the installed updater"); };
  const found = await updates.check();
  assert.strictEqual(requested[0], `https://api.github.com/repos/${repo}/releases/latest`);
  assert.strictEqual(found.release.notes, "Notes");
  await updates.open("portable");
  assert.deepStrictEqual(opened, [`https://github.com/${repo}/releases/download/v2.7.0/${PORTABLE_ASSET}`]);
  assert.strictEqual((await updates.install()).phase, "available");
  assert.strictEqual(await portableRelease(repo, "2.7.0", fetchRelease), null);
  reply.prerelease = true;
  assert.strictEqual(await portableRelease(repo, "2.6.23", fetchRelease), null);
});

test("update artifacts are checked against both hashes and signed builds must pin a publisher", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-update-verify-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const setup = "Islet-zh-TW-Setup-x64.exe", bytes = "installer";
  const sha = createHash("sha512").update(bytes).digest("base64");
  fs.writeFileSync(path.join(dir, setup), bytes);
  fs.writeFileSync(path.join(dir, setup + ".blockmap"), "map");
  fs.writeFileSync(path.join(dir, PORTABLE_ASSET), "portable");
  fs.writeFileSync(path.join(dir, "latest.yml"), `version: 2.7.0\nfiles:\n  - url: ${setup}\n    sha512: ${sha}\n    size: ${bytes.length}\npath: ${setup}\nsha512: ${sha}\n`);
  const resources = path.join(dir, "win-unpacked", "resources");
  fs.mkdirSync(resources, { recursive: true });
  const config = path.join(resources, "app-update.yml");
  fs.writeFileSync(config, "provider: github\n");
  checksums(dir);
  await verify(dir, "2.7.0");
  await assert.rejects(verify(dir, "2.7.0", { signed: true }), /pin a publisher/);
  fs.writeFileSync(config, "provider: github\npublisherName:\n  - Verified Publisher\n");
  await verify(dir, "2.7.0", { signed: true });
  fs.writeFileSync(path.join(dir, PORTABLE_ASSET), "modified");
  await assert.rejects(verify(dir, "2.7.0"), /SHA256SUMS/);
  fs.writeFileSync(path.join(dir, setup), "modified setup");
  await assert.rejects(verify(dir, "2.7.0"), /latest.yml/);
});
