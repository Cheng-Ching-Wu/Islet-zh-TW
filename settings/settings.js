// Settings form: every change is saved straight away.
// display language (zh-TW fork): the page's own text is translated in place; script text goes through tr()
const { tr } = window.I18N;
{ const l = window.settings.i18n?.(); if (l) window.I18N.setLang(l.lang, l.strings); window.I18N.translateDom(document); }
const form = document.querySelector("main");
const field = n => form.querySelector(`[name="${n}"]`);
const status = document.getElementById("status");
const geminiText = document.getElementById("geminiUsageText");
const geminiState = document.getElementById("geminiUsageStatus");
const geminiClear = document.getElementById("geminiUsageClear");
const geminiImport = document.getElementById("geminiUsageImport");
const geminiProfile = document.getElementById("geminiUsageProfile");
const geminiExtensionStatus = document.getElementById("geminiExtensionStatus");
const musicSource = document.getElementById("mediaSource");
const musicSourceStatus = document.getElementById("mediaSourceStatus");
let saved, saves = 0, loaded = false, changedEarly = false;
let geminiExtensionState;
let musicSources = [];

function showMusicSourceStatus() {
  if (musicSource.value && !musicSources.some(source => source.id === musicSource.value)) {
    musicSourceStatus.textContent = tr("Using automatic selection until the selected app is available.");
  } else {
    musicSourceStatus.textContent = musicSources.length ? "" : tr("Start playback in an app to add it to this list.");
  }
}
function drawMusicSources(sources, selected = musicSource.value, selectedName = "") {
  musicSources = sources ?? [];
  const previous = [...musicSource.options].find(option => option.value === selected)?.textContent;
  musicSource.options.length = 1;
  for (const { id, name } of musicSources) {
    const sameName = musicSources.some(other => other.id !== id && other.name === name);
    musicSource.append(Object.assign(document.createElement("option"), { value: id, textContent: sameName ? `${name} (${id})` : name }));
  }
  if (selected && !musicSources.some(source => source.id === selected)) {
    musicSource.append(Object.assign(document.createElement("option"), { value: selected, textContent: previous || selectedName || selected }));
  }
  musicSource.value = selected || "";
  showMusicSourceStatus();
}
musicSource.addEventListener("change", showMusicSourceStatus);
window.settings.onMediaSources?.(drawMusicSources);

function labelGeminiProfiles() {
  for (const option of [...geminiProfile.options].slice(1)) {
    option.textContent = option.value === "Default" ? tr("Chrome extension · Default profile") : tr("Chrome extension · {profile}", { profile: option.value });
  }
}
function setGeminiProfiles(profiles, selected) {
  for (const profile of new Set([...(profiles ?? []), selected].filter(Boolean))) {
    const option = document.createElement("option");
    option.value = profile;
    geminiProfile.append(option);
  }
  labelGeminiProfiles();
}
function showGeminiExtension(state) {
  geminiExtensionState = state;
  const profile = geminiProfile.value;
  if (!profile) geminiExtensionStatus.textContent = geminiProfile.options.length === 1 ? tr("Install Gemini Usage Extension in Chrome, then reopen Islet settings to select your profile.") : "";
  else if (state?.profile !== profile) geminiExtensionStatus.textContent = tr("Looking for saved Gemini usage…");
  else if (state.status === "missing") geminiExtensionStatus.textContent = tr("Gemini Usage Extension was not found in this Chrome profile.");
  else if (state.status === "unavailable") geminiExtensionStatus.textContent = tr("Couldn't read the Chrome extension's saved usage. Islet will retry.");
  else if (state.at) geminiExtensionStatus.textContent = tr("Extension usage checked by Chrome at {date}", { date: new Date(state.at).toLocaleString(document.documentElement.lang) });
  else geminiExtensionStatus.textContent = tr("Open Gemini Usage Extension in Chrome and select Refresh to save the first reading.");
}
geminiProfile.addEventListener("change", () => showGeminiExtension(geminiExtensionState));
window.settings.onGeminiExtensionUsage?.(showGeminiExtension);

function showGeminiUsage(at) {
  geminiClear.hidden = !at;
  geminiState.textContent = at ? tr("Usage imported {date}", { date: new Date(at).toLocaleString(document.documentElement.lang) }) : "";
}
async function changeGeminiUsage(text) {
  geminiClear.disabled = geminiImport.disabled = true;
  try {
    const result = await window.settings.importGeminiUsage(text);
    if (!result) { geminiState.textContent = tr("Gemini usage figures weren't found in that text."); return; }
    if (geminiText.value === text) geminiText.value = "";
    showGeminiUsage(result.at);
  } catch { geminiState.textContent = tr("Couldn't save Gemini usage."); }
  finally { geminiClear.disabled = geminiImport.disabled = false; }
}
document.getElementById("geminiUsagePage").onclick = () => {
  window.settings.openGeminiUsage().catch(() => { geminiState.textContent = tr("Couldn't open the Gemini usage page."); });
};
document.getElementById("geminiUsageExtension").onclick = () => {
  window.settings.openGeminiExtension().catch(() => { geminiState.textContent = tr("Couldn't open the Chrome Web Store."); });
};
geminiImport.onclick = () => changeGeminiUsage(geminiText.value);
geminiClear.onclick = () => changeGeminiUsage(null);

const copilotToken = document.getElementById("copilotToken");
const copilotStatus = document.getElementById("copilotUsageStatus");
const copilotButtons = ["copilotConnect", "copilotRefresh", "copilotDisconnect"].map(id => document.getElementById(id));
const copilotMessages = {
  invalidToken: "Enter a fine-grained GitHub token.",
  unauthorized: "GitHub denied access. Check the token and its Plan read permission.",
  unavailable: "GitHub did not return a personal Copilot usage report.",
  limited: "GitHub is rate limiting Copilot usage checks. Try again later.",
  storage: "Islet couldn't read or save the encrypted Copilot token.",
  network: "Couldn't refresh GitHub Copilot usage.",
};
let copilotState, copilotBusy = false;
function showCopilotUsage(state) {
  copilotState = state;
  for (const button of copilotButtons.slice(1)) button.hidden = !state?.connected;
  const issue = copilotMessages[state?.error || state?.status];
  const who = state?.connected ? tr("Connected as {login}", { login: state.login }) : "";
  const updated = state?.snapshot?.at ? tr("Usage checked {date}", { date: new Date(state.snapshot.at).toLocaleString(document.documentElement.lang) }) : "";
  copilotStatus.textContent = [who, issue ? tr(issue) : updated].filter(Boolean).join(" · ");
}
async function changeCopilotUsage(action) {
  const token = action === "connect" ? copilotToken.value : undefined;
  copilotToken.value = "";
  copilotBusy = true;
  for (const button of copilotButtons) button.disabled = true;
  copilotStatus.textContent = tr("Checking Copilot usage…");
  try { showCopilotUsage(await window.settings.copilotUsage(action, token)); }
  catch { showCopilotUsage({ ...copilotState, error: "network" }); }
  finally {
    copilotBusy = false;
    for (const button of copilotButtons) button.disabled = false;
  }
}
document.getElementById("copilotTokenPage").onclick = () => {
  window.settings.copilotTokenPage().catch(() => { copilotStatus.textContent = tr("Couldn't open GitHub token settings."); });
};
copilotButtons[0].onclick = () => changeCopilotUsage("connect");
copilotButtons[1].onclick = () => changeCopilotUsage("refresh");
copilotButtons[2].onclick = () => changeCopilotUsage("disconnect");
window.settings.onCopilotUsage?.(state => { if (!copilotBusy) showCopilotUsage(state); });

const read = el => (el.type === "checkbox" || el.type === "radio" ? el.checked : el.value);
const snapshot = () => new Map([...form.querySelectorAll("[name]")].map(el => [el, read(el)]));

// `since` is the form when this answer was asked for: a field that differs now holds
// newer input than the answer, so it's left alone
function fill(s, since) {
  const fresh = el => read(el) === since.get(el);
  for (const el of form.querySelectorAll("[name]")) {
    if (!fresh(el) || (document.activeElement === el && el.type === "text")) continue;
    const v = s[el.name];
    if (el.type === "checkbox") el.checked = !!v;
    else if (el.type !== "radio" && v !== undefined && v !== null) el.value = v;
  }
  const fixed = /^#[0-9a-f]{6}$/i.test(s.accent);
  if (fresh(field("accentColor"))) field("accentColor").value = fixed ? s.accent : "#bf8cff";
  const mode = form.querySelector(`[name="accentMode"][value="${fixed ? "fixed" : "album"}"]`);
  if (fresh(mode)) mode.checked = true;
}

function collect() {
  const out = {};
  for (const el of form.querySelectorAll("[name]")) {
    if (el.type === "radio" || el.name === "accentColor") continue;
    out[el.name] = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value.trim();
  }
  out.accent = form.querySelector('[name="accentMode"]:checked').value === "fixed" ? field("accentColor").value : "album";
  return out;
}

async function save() {
  const mine = ++saves, since = snapshot();
  try {
    saved = await window.settings.save(collect());
    if (mine === saves) fill(saved, since); // a newer save's answer is still to come
    status.textContent = tr("Saved.");
  } catch (e) {
    status.textContent = tr("Couldn't save: {error}", { error: e.message });
  }
  clearTimeout(form._t);
  form._t = setTimeout(() => (status.textContent = ""), 2000);
}
// before the settings have loaded the form is mostly empty: saving it would wipe them
form.addEventListener("change", e => { if (e?.target && !e.target.name) return; if (loaded) save(); else changedEarly = true; });
let inputDirty = false;
form.addEventListener("input", e => { if (e?.target && !e.target.name) return; inputDirty = true; if (loaded) save(); else changedEarly = true; });
window.addEventListener?.("beforeunload", e => {
  if (!loaded || !inputDirty) return;
  if (!flushSettings()) { e.preventDefault(); e.returnValue = false; }
});
function flushSettings() {
  if (!loaded || !inputDirty) return true;
  const result = window.settings.saveSync(collect());
  if (!result.ok) status.textContent = tr("Couldn't save: {error}", { error: result.error });
  return result.ok;
}
window.isletSaveBeforeUpdate = async () => flushSettings() && (await window.settingsEditors?.flush()) !== false;
// picking a colour means using it
field("accentColor").addEventListener("input", () => { form.querySelector('[name="accentMode"][value="fixed"]').checked = true; });

// custom pet: shown by name, picked or cleared through the main process
function drawPet(s) {
  document.getElementById("petName").textContent = s.petName || tr("the cat");
  document.getElementById("petClear").hidden = !s.petName;
  document.getElementById("petDoudou").hidden = s.customPet === "doudou";
  if (s.version) document.getElementById("appVersion").textContent = tr("Islet-zh-TW version {version}", { version: s.version }); // zh-TW fork
}
for (const [id, call] of [["petDoudou", "useDoudou"], ["petPick", "pickPet"], ["petClear", "clearPet"]]) {
  document.getElementById(id).addEventListener("click", async () => {
    try { saved = await window.settings[call](); fill(saved, snapshot()); drawPet(saved); status.textContent = saved.petName ? tr("Pet: {name}", { name: saved.petName }) : tr("Back to the cat."); }
    catch (e) { status.textContent = tr("Couldn't use that pet: {error}", { error: e.message.replace(/^.*Error: /, "") }); }
  });
}

// Theme Studio: share the current look as a code, or apply someone else's
document.getElementById("themeCopy").addEventListener("click", async () => {
  const code = await window.settings.themeCode();
  try { await navigator.clipboard.writeText(code); status.textContent = tr("Theme code copied."); }
  catch { document.getElementById("themeCode").value = code; status.textContent = tr("Copy the code from the box."); }
});
document.getElementById("themeApply").addEventListener("click", async () => {
  const box = document.getElementById("themeCode");
  try {
    saved = await window.settings.themeApply(box.value);
    fill(saved, snapshot());
    box.value = "";
    status.textContent = tr("Theme applied.");
  } catch { status.textContent = tr("That isn't an Islet theme code."); }
});

// the language was switched (here or from the tray): redraw in place, nothing is saved again
window.settings.onLang?.(({ lang, strings }) => {
  window.I18N.setLang(lang, strings);
  window.I18N.translateDom(document);
  status.textContent = "";
  if (saved) drawPet(saved);
  window.settingsEditors?.translate();
  window.settingsUpdates?.translate();
  labelGeminiProfiles();
  showGeminiExtension(geminiExtensionState);
  showMusicSourceStatus();
  if (!copilotBusy) showCopilotUsage(copilotState);
  const sel = field("language");
  if (sel && sel.value !== lang && document.activeElement !== sel) sel.value = lang;
});
const atStart = snapshot();
window.settings.load().then(s => {
  window.settingsEditors?.load(s);
  window.settingsUpdates?.load(s.updateState);
  showGeminiUsage(s.geminiUsage?.at);
  if (!copilotBusy && !copilotState) showCopilotUsage(s.copilotUsage);
  setGeminiProfiles(s.geminiProfiles, s.geminiUsageProfile);
  const selectedMusicSource = musicSource.value !== atStart.get(musicSource) ? musicSource.value : s.mediaSource ?? "";
  drawMusicSources(s.mediaSources, selectedMusicSource, selectedMusicSource === s.mediaSource ? s.selectedMediaSourceName : "");
  saved = s; fill(s, atStart); drawPet(s); loaded = true;
  showGeminiExtension(geminiExtensionState ?? s.geminiExtensionUsage);
  if (changedEarly) save();
});
