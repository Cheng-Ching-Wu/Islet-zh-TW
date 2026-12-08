const field = id => document.getElementById(id);
// display language (zh-TW fork)
const { tr } = window.I18N;
{ const l = window.welcome.i18n?.(); if (l) window.I18N.setLang(l.lang, l.strings); window.I18N.translateDom(document); }
window.welcome.onLang?.(({ lang, strings }) => { window.I18N.setLang(lang, strings); window.I18N.translateDom(document); });

window.welcome.load().then(({ agents, node }) => {
  field("login").checked = true;
  field("notifications").checked = true;
  field("hooks").checked = agents;
  if (!node) field("hooksNote").textContent += tr(" The hooks need Node.js on your PATH, and it wasn't found.");
});

field("continue").addEventListener("click", async () => {
  field("continue").disabled = true;
  try {
    await window.welcome.finish({ login: field("login").checked, notifications: field("notifications").checked, hooks: field("hooks").checked });
  } catch (e) {
    field("status").textContent = tr("Couldn't connect the hooks: {error}. Turn that option off to continue.", { error: e.message });
    field("continue").disabled = false;
  }
});
