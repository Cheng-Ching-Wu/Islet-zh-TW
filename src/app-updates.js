const { parseVersion, compare } = require("./agent-updates");

const PORTABLE_ASSET = "Islet-zh-TW-Portable-x64.exe";
const FIRST_CHECK = 30000, CHECK_INTERVAL = 6 * 60 * 60 * 1000;
const newVersion = (value, current) => {
  const version = parseVersion({ version: value });
  return version && compare(version, current) > 0 ? version : "";
};

function releaseInfo(repo, version, body) {
  return {
    version, notes: typeof body === "string" ? body.slice(0, 16000) : "",
    page: `https://github.com/${repo}/releases/tag/v${version}`,
  };
}

async function portableRelease(repo, current, fetchRelease = fetch) {
  const response = await fetchRelease(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Islet-zh-TW" },
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 404) return null; // no published release
  if (!response.ok) throw new Error(`GitHub release request returned HTTP ${response.status}`);
  const result = await response.json();
  const version = newVersion(/^v\d+\.\d+\.\d+$/.test(result?.tag_name) ? result.tag_name.slice(1) : "", current);
  if (!version || result.draft !== false || result.prerelease !== false) return null;
  const available = Array.isArray(result.assets) && result.assets.some(asset => asset?.name === PORTABLE_ASSET && asset.state === "uploaded");
  if (!available) return null;
  return {
    ...releaseInfo(repo, version, result.body),
    portable: `https://github.com/${repo}/releases/download/v${version}/${PORTABLE_ASSET}`,
  };
}

function create({ mode, version, repo, updater, preferences, saveDismissed, publish, announce, prepare, setQuitting, openExternal, log = console.warn, fetchRelease }) {
  let phase = "idle", release = null, percent = null, error = "", announced = "", installStarted = false;
  let checking = null, first = null, timer = null;
  const view = () => ({ mode, version, phase, release, percent, error, dismissed: !!release && release.version === preferences().dismissed });
  function update(next, failure = "") {
    phase = next;
    error = failure;
    publish(view());
  }

  if (updater) {
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowDowngrade = false;
    updater.on("download-progress", info => {
      if (phase !== "downloading") return;
      percent = Number.isFinite(info.percent) ? Math.max(0, Math.min(100, Math.floor(info.percent))) : null;
      publish(view());
    });
    updater.on("error", reason => {
      if (!installStarted) return; // checking and downloading report their promise failures
      installStarted = false;
      setQuitting(false);
      log("update install", reason.message);
      update("ready", "install");
    });
  }

  async function availableRelease() {
    if (mode === "portable") return portableRelease(repo, version, fetchRelease);
    const result = await updater.checkForUpdates();
    const info = result?.updateInfo;
    const next = result?.isUpdateAvailable && newVersion(info?.version, version);
    return next ? releaseInfo(repo, next, info.releaseNotes) : null;
  }
  function check(background = false) {
    if (mode === "source" || (background && !preferences().automatic) || phase === "downloading" || phase === "installing") return Promise.resolve(view());
    if (checking) return checking;
    const previous = phase;
    update("checking");
    checking = (async () => {
      try {
        const next = await availableRelease();
        const ready = previous === "ready" && next && next.version === release?.version;
        release = next;
        percent = ready ? 100 : null;
        update(ready ? "ready" : next ? "available" : "current");
        if (background && preferences().automatic && next && next.version !== announced && !view().dismissed) {
          announced = next.version;
          announce(next.version);
        }
      } catch (reason) {
        log("update check", reason.message);
        update(previous, "check");
      } finally { checking = null; }
      return view();
    })();
    return checking;
  }

  async function download() {
    if (mode !== "installed" || phase !== "available") return view();
    percent = null;
    update("downloading");
    try {
      await updater.downloadUpdate(); // electron-updater checks latest.yml's SHA-512 and the configured publisher
      percent = 100;
      update("ready");
    } catch (reason) {
      log("update download", reason.message);
      percent = null;
      update("available", "download");
    }
    return view();
  }

  async function install() {
    if (mode !== "installed" || phase !== "ready") return view();
    update("installing");
    try { await prepare(); }
    catch (reason) {
      log("save before update", reason.message);
      update("ready", "save");
      return view();
    }
    try {
      installStarted = true;
      setQuitting(true);
      updater.quitAndInstall(true, true);
    } catch (reason) {
      installStarted = false;
      setQuitting(false);
      log("update install", reason.message);
      update("ready", "install");
    }
    return view();
  }

  function later() {
    if (!release || !["available", "ready"].includes(phase)) return view();
    try { saveDismissed(release.version); update(phase); }
    catch (reason) { log("dismiss update", reason.message); update(phase, "later"); }
    return view();
  }

  function backgroundCheck() { check(true); }
  function start() {
    if (mode === "source" || timer) return;
    first = setTimeout(backgroundCheck, FIRST_CHECK);
    timer = setInterval(backgroundCheck, CHECK_INTERVAL);
  }
  function stop() { clearTimeout(first); clearInterval(timer); first = timer = null; }
  async function open(which) {
    const url = which === "portable" ? release?.portable : release?.page;
    if (url) await openExternal(url);
  }
  return { view, check, download, install, later, start, stop, open };
}

module.exports = { create, portableRelease, PORTABLE_ASSET };
