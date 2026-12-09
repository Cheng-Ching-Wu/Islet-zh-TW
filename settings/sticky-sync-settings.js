// zh-TW fork: Settings for syncing sticky notes through a cloud drive folder (src/sticky-sync.js).
(() => {
  const { tr } = window.I18N;
  const api = window.settings;
  const el = id => document.getElementById(id);
  const folder = el("stickySyncFolder"), line = el("stickySyncStatus");
  const buttons = { choose: el("stickySyncChoose"), now: el("stickySyncNow"), off: el("stickySyncOff"), recreate: el("stickySyncRecreate") };
  let status = null, failed = "";

  const when = t => new Date(t).toLocaleString(document.documentElement.lang);
  function describe(s) {
    if (failed) return failed;
    if (!s.folder) return "";
    if (s.running) return tr("Syncing…");
    if (s.folderMissing) return tr("The sync folder is missing. Syncing is paused until it comes back, or recreate it with this computer's notes.");
    if (s.lastError) return tr("Couldn't sync ({error})", { error: s.lastError });
    const parts = [];
    if (s.lastSyncAt) parts.push(tr("Last synced {date}", { date: when(s.lastSyncAt) }));
    const r = s.lastReport;
    if (r) {
      const changed = [];
      if (r.uploaded) changed.push(tr("{n} sent", { n: r.uploaded }));
      if (r.downloaded) changed.push(tr("{n} received", { n: r.downloaded }));
      if (r.deleted) changed.push(tr("{n} deleted", { n: r.deleted }));
      if (changed.length) parts.push(changed.join(" · "));
      if (r.conflicts) parts.push(tr("{n} edited on two computers: the other version was kept as a conflicted copy", { n: r.conflicts }));
      if (r.warnings?.length) parts.push(tr("{n} files couldn't be read or written", { n: r.warnings.length }));
    }
    if (!s.cloud) parts.push(tr("This folder doesn't look like it is in a cloud drive, so other computers may not get it."));
    return parts.join("\n");
  }
  function draw(s) {
    status = s;
    folder.textContent = s.folder ? tr("Folder: {path}", { path: s.folder }) : tr("Off");
    line.textContent = describe(s);
    line.style.whiteSpace = "pre-line";
    buttons.choose.textContent = s.folder ? tr("Change folder…") : tr("Choose folder…");
    buttons.now.hidden = buttons.off.hidden = !s.folder;
    buttons.recreate.hidden = !s.folderMissing;
    for (const b of Object.values(buttons)) b.disabled = !!s.running;
  }
  async function act(action) {
    failed = "";
    try {
      const s = await api.stickySync(action);
      if (s) draw(s); else draw(await api.stickySync("status"));
    } catch (e) {
      failed = tr("Couldn't sync ({error})", { error: String(e.message || e).replace(/^.*Error: /, "") });
      if (status) draw(status);
    }
  }
  buttons.choose.addEventListener("click", () => act("choose"));
  buttons.now.addEventListener("click", () => act("now"));
  buttons.off.addEventListener("click", () => act("off"));
  buttons.recreate.addEventListener("click", () => act("recreate"));
  api.onStickySync(s => { failed = ""; draw(s); });
  api.onLang?.(() => setTimeout(() => { if (status) draw(status); })); // after settings.js has switched the language
  api.stickySync("status").then(draw);
})();
