// Islet zh-TW: checks the display-language dictionaries against the source.
//
//   node scripts/i18n-check.js            report; exits 1 when a key is missing
//   node scripts/i18n-check.js --write    also adds newly found keys to src/locales/en.json
//   node scripts/i18n-check.js --strict   also fails on suspected unwrapped English text
//
// Keys are the English text itself. They come from
//   1. tr("...") / trn("...", "...") calls with a literal string in src/, renderer/ and settings/
//   2. the static text and title / placeholder / aria-label / alt attributes of the HTML pages
//      (src/i18n.js translateDom() swaps them at run time)
//   3. text passed to tr() through a table or a variable (labels, pet lines, city names): these are
//      listed in en.json by hand; the "suspected" list below shows candidates that are in neither file.
// en.json is the catalogue of every key; zh-TW.json must translate each one. A key zh-TW lacks still
// shows in English at run time (never blank), which is what happens to new upstream text until it is added.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const LOCALES = path.join(root, "src", "locales");
const args = new Set(process.argv.slice(2));
const DIRS = ["src", "renderer", "settings"];
const SKIP_FILES = new Set(["src/i18n.js"]);

const crlf = s => s.replace(/\n/g, "\r\n") + "\r\n"; // the repo keeps CRLF
const rel = f => path.relative(root, f).split(path.sep).join("/");
const list = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e => {
  const p = path.join(root, dir, e.name);
  if (e.isDirectory()) return e.name === "locales" || e.name === "vendor" ? [] : list(path.join(dir, e.name)); // vendor: bundled third-party code (renderer/vendor)
  return [p];
});
const files = DIRS.flatMap(list).filter(f => !SKIP_FILES.has(rel(f)));
const jsFiles = files.filter(f => f.endsWith(".js"));
const htmlFiles = files.filter(f => f.endsWith(".html"));

// a JS string literal's value (no template substitutions)
function unquote(q, body) {
  if (q === "`" && body.includes("${")) return null;
  try { return q === "`" ? body.replace(/\\`/g, "`").replace(/\\\\/g, "\\") : JSON.parse(q === '"' ? `"${body}"` : `"${body.replace(/\\'/g, "'").replace(/"/g, '\\"')}"`); }
  catch { return null; }
}
const LIT = String.raw`(["'\x60])((?:\\.|(?!\1)[^\\])*)\1`;

// ---- 1. tr() calls ----
const used = new Map(); // key -> first place it was seen
const add = (k, where) => { if (k && !used.has(k)) used.set(k, where); };
for (const f of jsFiles) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const m of line.matchAll(new RegExp(String.raw`\btrn?\(\s*` + LIT + String.raw`(?:\s*,\s*` + LIT + ")?", "g"))) {
      const one = unquote(m[1], m[2]);
      if (one !== null) add(one, `${rel(f)}:${i + 1}`);
      if (/\btrn\(/.test(m[0]) && m[3]) { const other = unquote(m[3], m[4]); if (other !== null) add(other, `${rel(f)}:${i + 1}`); }
    }
  });
}

// ---- 2. static HTML text ----
const decode = s => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
for (const f of htmlFiles) {
  let html = fs.readFileSync(f, "utf8");
  html = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/<(\w+)\b[^>]*data-no-i18n[^>]*>[\s\S]*?<\/\1>/gi, ""); // \b: the whole tag name ("<input" is not "<i")
  for (const m of html.matchAll(/>([^<]+)</g)) {
    const t = decode(m[1]).trim();
    if (/[A-Za-z]/.test(t)) add(t, rel(f));
  }
  for (const m of html.matchAll(/\s(?:title|placeholder|aria-label|alt|label)="([^"]*)"/g)) {
    const t = decode(m[1]).trim();
    if (/[A-Za-z]/.test(t)) add(t, rel(f));
  }
}

// ---- dictionaries ----
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { if (e.code === "ENOENT") return {}; throw new Error(`${rel(f)}: ${e.message}`); } };
const enFile = path.join(LOCALES, "en.json"), zhFile = path.join(LOCALES, "zh-TW.json");
const en = readJson(enFile), zh = readJson(zhFile);

const missingEn = [...used.keys()].filter(k => !(k in en));
if (args.has("--write") && missingEn.length) {
  for (const k of missingEn) en[k] = k;
  fs.writeFileSync(enFile, crlf(JSON.stringify(en, null, 2)));
  console.log(`added ${missingEn.length} key(s) to src/locales/en.json`);
}
const enNow = args.has("--write") ? en : en;
const missingZh = Object.keys(enNow).filter(k => typeof zh[k] !== "string" || !zh[k].trim());
const staleZh = Object.keys(zh).filter(k => !(k in enNow));
// placeholders must match: a translation that drops or renames {n} would show a raw brace or lose the value
const holes = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(",");
const badHoles = Object.keys(enNow).filter(k => typeof zh[k] === "string" && holes(k) !== holes(zh[k]));
// Simplified-Chinese or mainland wording that the zh-TW style guide rules out (LOCALIZATION.md)
const AVOID = ["设置", "設置", "剪貼板", "文件夾", "內存", "軟件", "硬件", "網絡", "信息", "默認", "禁用", "保存", "加載", "刷新", "屏幕", "視頻", "音頻", "應用程序", "進程", "日誌", "賬號", "置頂", "便簽", "系統托盤", "快捷方式", "鼠標", "數據", "服務器", "端口", "線程", "緩存", /登錄(?!檔)/, "支持"]; // 登錄檔 (Registry) is the Windows zh-TW term; 登錄 for sign-in is not
const hit = (w, v) => (w instanceof RegExp ? w.test(v) : v.includes(w));
const wording = Object.entries(zh).flatMap(([k, v]) => AVOID.filter(w => hit(w, String(v))).map(w => `${w} in "${k}" -> "${v}"`));

// ---- 3. suspected English UI text that isn't wrapped and isn't a known key ----
// string literals with two or more words, a capital start or a sentence end, in UI-facing files
const UI = /^(renderer\/(notch|pet|sliders|blackhole)\.js|settings\/.*\.js|src\/(main|focus-log|missed|phone-drop|pet-pack|weather|build-status|gh-activity|claude-bridge|file-actions|clip-actions|dev-tools|github-notify|search|pomodoro|mixer|spotify-web)\.js)$/;
const IGNORE = /^(-|\$|\.|\/|#|[a-z]+:|[A-Z_]+$|https?:|ms-settings|application\/|text\/|[a-z]+[A-Z]\w*$|[\w.-]+\.(js|json|ps1|exe|png|zip)$)/;
// literals checked once and found not to be display text (process names, time zones, internal errors)
const ignoreFile = path.join(__dirname, "i18n-ignore.json");
const ignored = new Set(fs.existsSync(ignoreFile) ? readJson(ignoreFile) : []);
const suspected = [], suspectedText = new Set();
for (const f of jsFiles.filter(f => UI.test(rel(f)))) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    if (/^\s*\/\//.test(line) || /console\.(warn|log|error)|require\(|querySelector|getElementById|classList|setAttribute\("(aria-pressed|aria-expanded|role)|ipcMain|ipcRenderer|send\("|\.on\("|spawn|execFile|Error\("HTTP/.test(line)) return;
    for (const m of line.matchAll(new RegExp(LIT, "g"))) {
      const s = unquote(m[1], m[2]);
      if (s === null || s.length < 4 || IGNORE.test(s) || s in en || ignored.has(s)) continue;
      if (!/[A-Za-z]{2,}/.test(s) || !(/\s/.test(s.trim()) || /^[A-Z][a-z]+$/.test(s))) continue;
      if (/[<>{}=;]|\\n/.test(s) && !/\{\w+\}/.test(s)) continue; // markup, code, CSS
      const before = line.slice(0, m.index);
      if (/\btrn?\(\s*$/.test(before)) continue;
      suspected.push(`${rel(f)}:${i + 1}  ${s.slice(0, 80)}`);
      suspectedText.add(s);
    }
  });
}

// ---- report ----
const show = (title, items, max = 400) => { if (!items.length) return; console.log(`\n${title} (${items.length})`); for (const x of items.slice(0, max)) console.log("  " + x); };
show("Keys used in the source but missing from en.json", missingEn.filter(k => !(k in en)).map(k => `${JSON.stringify(k)}  (${used.get(k)})`));
show("Keys without a zh-TW translation (shown in English)", missingZh.map(k => JSON.stringify(k)));
show("Placeholders differ between the key and its zh-TW text", badHoles.map(k => `${JSON.stringify(k)} -> ${JSON.stringify(zh[k])}`));
show("zh-TW wording to avoid (LOCALIZATION.md)", wording);
show("zh-TW entries no longer in en.json (stale; safe to delete)", staleZh.map(k => JSON.stringify(k)));
show("Suspected untranslated English text (not wrapped in tr(), not a key)", suspected);

if (args.has("--write-ignore")) { // after a review: every suspected literal left is not display text
  fs.writeFileSync(ignoreFile, crlf(JSON.stringify([...new Set([...ignored, ...suspectedText])].sort(), null, 2)));
  console.log(`wrote ${rel(ignoreFile)}`);
}
const keys = Object.keys(enNow).length, done = keys - missingZh.length;
console.log(`\n${keys} keys, ${done} translated to zh-TW (${keys ? (100 * done / keys).toFixed(1) : 0}%), ${used.size} found in the source`);
const errors = missingEn.filter(k => !(k in en)).length + missingZh.length + badHoles.length + wording.length + (args.has("--strict") ? suspected.length : 0);
if (errors) { console.log("i18n check failed"); process.exit(1); }
console.log("i18n check passed");
