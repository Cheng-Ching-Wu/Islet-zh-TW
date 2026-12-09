(() => {
  const { tr } = window.I18N;
  const api = window.settings;
  const el = id => document.getElementById(id);
  const buttons = {
    check: el("updateCheck"), download: el("updateDownload"), install: el("updateInstall"),
    later: el("updateLater"), release: el("updateRelease"), portable: el("updatePortable"),
  };
  let state = null, shownNotes = "", actionError = false;

  function formatNotes(text) {
    if (!/<\/(?:p|li|ul|div|h[1-6])\s*>/i.test(text)) return text;
    // Atom release notes are HTML. Keep only the text in this inert template.
    const template = document.createElement("template");
    template.innerHTML = text.replace(/<\/(p|li|h[1-6]|div)\s*>|<br\s*\/?>/gi, "$&\n");
    template.content.querySelectorAll("script,style").forEach(element => element.remove());
    return template.content.textContent.trim();
  }

  function status() {
    if (actionError) return tr("Couldn't open the download or release page.");
    if (state.error === "check") return tr("Couldn't check for updates. Please try again.");
    if (state.error === "download") return tr("Couldn't download or verify the update. Please try again.");
    if (state.error === "save") return tr("Some open changes couldn't be saved. Check your notes and settings, then try again.");
    if (state.error === "install") return tr("Couldn't start the installer. Please try again.");
    if (state.error === "later") return tr("Couldn't save the reminder preference.");
    if (state.mode === "source") return tr("This source copy is updated through Git.");
    if (state.phase === "checking") return tr("Checking for updates…");
    if (state.phase === "downloading") return tr("Downloading update…");
    if (state.phase === "installing") return tr("Saving open changes and preparing to restart…");
    if (state.release && state.dismissed) return tr("Reminder hidden for version {version}.", { version: state.release.version });
    if (state.phase === "ready") return tr("Download verified. You can restart to install.");
    if (state.phase === "current") return tr("You're using the latest available version.");
    if (state.release) return tr("Islet {version} is available", { version: state.release.version });
    return state.mode === "portable" ? tr("Portable updates open the download in your browser.") : tr("Check GitHub Releases for a new version.");
  }

  function draw() {
    if (!state) return;
    const { phase, mode, release, dismissed, percent } = state;
    const ready = phase === "ready", available = phase === "available";
    const busy = ["checking", "downloading", "installing"].includes(phase);
    const message = el("updateStatus");
    message.textContent = status();
    message.classList.toggle("error", Boolean(state.error || actionError));
    document.querySelector('[name="autoCheckUpdates"]').disabled = mode === "source";
    buttons.check.hidden = mode === "source";
    buttons.check.disabled = busy;
    buttons.download.hidden = mode !== "installed" || !available;
    buttons.install.hidden = mode !== "installed" || !ready;
    buttons.portable.hidden = !available || !release?.portable;
    buttons.later.hidden = !(available || ready) || dismissed;
    buttons.release.hidden = !release || phase === "installing";
    el("updateProgress").hidden = phase !== "downloading";
    if (percent === null) el("updateBar").removeAttribute("value");
    else el("updateBar").value = percent;
    el("updatePercent").value = percent === null ? "" : `${percent}%`;
    const notes = release?.notes || "";
    el("updateNotes").hidden = !notes;
    if (shownNotes !== notes) { shownNotes = notes; el("updateNotesText").textContent = formatNotes(notes); }
  }

  function receive(value) { if (value?.mode) { state = value; draw(); } }
  api.onUpdateState(receive);
  for (const [action, button] of Object.entries(buttons)) {
    button.onclick = async () => {
      actionError = false;
      draw();
      try { receive(await api.updateAction(action)); }
      catch { actionError = true; draw(); }
    };
  }
  window.settingsUpdates = { load: receive, translate: draw };
})();
