// Islet zh-TW: the lint step. The app is plain JavaScript with no build step and no
// type checker, so "lint" means: every tracked .js file parses (node --check), every
// locale file is valid JSON with string values, and the i18n check passes.
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
let failed = 0;
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "src", "renderer", "settings", "hooks", "build", "scripts", "test"], { cwd: root, encoding: "utf8" })
  .split("\n").map(s => s.trim()).filter(f => f.endsWith(".js"));
for (const f of files) {
  try { execFileSync(process.execPath, ["--check", path.join(root, f)], { stdio: "pipe" }); }
  catch (e) { failed++; console.error(`syntax: ${f}\n${String(e.stderr || e.message).trim()}`); }
}
for (const f of fs.readdirSync(path.join(root, "src", "locales")).filter(f => f.endsWith(".json"))) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(root, "src", "locales", f), "utf8"));
    const bad = Object.entries(data).filter(([, v]) => typeof v !== "string");
    if (bad.length) { failed++; console.error(`locale ${f}: ${bad.length} non-string value(s), e.g. ${bad[0][0]}`); }
  } catch (e) { failed++; console.error(`locale ${f}: ${e.message}`); }
}
console.log(`syntax: ${files.length} file(s) checked`);
try { execFileSync(process.execPath, [path.join(__dirname, "i18n-check.js")], { stdio: "inherit" }); }
catch { failed++; }
if (failed) { console.error(`lint failed (${failed})`); process.exit(1); }
console.log("lint passed");
