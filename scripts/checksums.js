// Islet zh-TW: writes SHA256SUMS.txt for the release files in a folder (default dist/),
// in the format `sha256sum -c` and `Get-FileHash` comparisons expect: "<hex>  <name>".
// Usage: node scripts/checksums.js [dir]
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const RELEASE = [/^Islet-zh-TW-Setup-x64\.exe$/, /^Islet-zh-TW-Portable-x64\.exe$/, /^Islet-zh-TW-Setup-x64\.exe\.blockmap$/, /^latest\.yml$/];

function checksums(dir) {
  const names = fs.readdirSync(dir).filter(n => RELEASE.some(r => r.test(n))).sort();
  if (!names.some(n => n.endsWith(".exe"))) throw new Error(`no Islet-zh-TW .exe in ${dir}`);
  const lines = names.map(n => `${crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, n))).digest("hex")}  ${n}`);
  fs.writeFileSync(path.join(dir, "SHA256SUMS.txt"), lines.join("\n") + "\n");
  return lines;
}

module.exports = { checksums };

if (require.main === module) {
  try { for (const l of checksums(process.argv[2] || "dist")) console.log(l); }
  catch (e) { console.error(e.message); process.exit(1); }
}
