// Islet zh-TW: display language (zh-TW / en), shared by the main process and every window.
//
// Keys are the English text itself (gettext style): tr("Edited {file}", { file }).
// - A key missing from the current language falls back to its English text, never to a blank or a key id,
//   so text added upstream shows in English until it is translated (scripts/i18n-check.js lists it).
// - {name} placeholders are filled from vars; unknown placeholders are left as they are.
// The main process loads the dictionaries from src/locales/*.json; a window gets them from main over IPC
// (its preload is sandboxed and can't read files) and calls setLang(lang, strings).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.I18N = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const LANGS = ["zh-TW", "en"];
  const DEFAULT_LANG = "zh-TW";
  const LOCALES = { "zh-TW": "zh-TW", en: "en-US" };
  const HTML_LANG = { "zh-TW": "zh-Hant-TW", en: "en" };
  const NAMES = { "zh-TW": "繁體中文（台灣）", en: "English" };

  // until setLang runs (tests, or a module loaded before the config) text stays English
  let lang = "en", dict = {};

  const normalize = l => (LANGS.includes(l) ? l : DEFAULT_LANG);
  const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null ? String(vars[k]) : m)) : s);

  // main process only: the dictionary for a language, read from disk
  function load(l) {
    if (typeof require !== "function") return {};
    try { return require("./locales/" + normalize(l) + ".json"); } catch { return {}; }
  }

  function setLang(l, strings) {
    lang = normalize(l);
    dict = strings && typeof strings === "object" ? strings : load(lang);
    return lang;
  }

  function has(key) { return typeof dict[key] === "string" && dict[key] !== ""; }
  function tr(key, vars) {
    const k = String(key);
    return fill(has(k) ? dict[k] : k, vars);
  }
  // n === 1 picks `one`, anything else `other`; both get {n}
  function trn(one, other, n, vars) { return tr(n === 1 ? one : other, { n, ...vars }); }

  // ---- windows: translate the page's static text in place, and back again ----
  // Text nodes and a few attributes whose (trimmed) text is a key are swapped. The English original is
  // kept on the node, so switching back to English or to another language works without a reload. A node
  // whose text the page changed since (script-written text) is left to the script.
  const ATTRS = ["title", "placeholder", "aria-label", "alt", "label"];
  const SKIP = { SCRIPT: 1, STYLE: 1, CODE: 1, PRE: 1, TEXTAREA: 1 };
  const ORIG = typeof WeakMap === "function" ? new WeakMap() : null;
  function swap(text) {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
    if (!m[2]) return text;
    return m[1] + (lang === "en" ? m[2] : has(m[2]) ? dict[m[2]] : m[2]) + m[3];
  }
  function translateNode(node, get, set, slot) {
    const rec = ORIG.get(node) || {};
    const now = get();
    // first visit, or a script wrote new text since our last swap: what's there now is the original
    if (!(slot in rec) || rec[slot].shown !== now) rec[slot] = { en: now, shown: now };
    const next = swap(rec[slot].en);
    if (next !== now) set(next);
    rec[slot].shown = next;
    ORIG.set(node, rec);
  }
  function translateDom(rootNode) {
    if (!ORIG || typeof document === "undefined") return;
    const doc = rootNode && rootNode.ownerDocument ? rootNode.ownerDocument : document;
    const start = rootNode || doc.documentElement;
    const walker = doc.createTreeWalker(start, 1 | 4); // elements and text
    for (let n = walker.currentNode; n; n = walker.nextNode()) {
      if (n.nodeType === 3) {
        const p = n.parentElement;
        if (!p || SKIP[p.tagName] || p.closest("[data-no-i18n]")) continue;
        if (!/[A-Za-z]/.test(n.nodeValue)) continue;
        translateNode(n, () => n.nodeValue, v => { n.nodeValue = v; }, "text");
      } else if (n.nodeType === 1 && !n.closest("[data-no-i18n]")) {
        for (const a of ATTRS) if (n.hasAttribute(a)) translateNode(n, () => n.getAttribute(a), v => n.setAttribute(a, v), "@" + a);
      }
    }
    if (doc.documentElement) doc.documentElement.lang = HTML_LANG[lang];
    if (doc.title) {
      const t = doc.querySelector("title");
      if (t) translateNode(t, () => t.textContent, v => { t.textContent = v; }, "title");
    }
  }

  return {
    LANGS, DEFAULT_LANG, NAMES,
    setLang, normalize, load, tr, trn, translateDom,
    lang: () => lang,
    locale: () => LOCALES[lang],
    strings: () => dict,
  };
});
