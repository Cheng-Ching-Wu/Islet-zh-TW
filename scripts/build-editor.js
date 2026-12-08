// zh-TW fork: bundles the desktop sticky note's editor (scripts/sticky-editor.entry.js, Tiptap) into
// renderer/vendor/sticky-editor.js, and writes the licences of every package in it next to it
// (renderer/vendor/THIRD-PARTY-NOTICES.txt). The bundle is committed; CI rebuilds it and fails if it differs.
// usage: npm run build:editor
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

const root = path.join(__dirname, "..");
const outDir = path.join(root, "renderer", "vendor");

const result = esbuild.buildSync({
  entryPoints: [path.join(__dirname, "sticky-editor.entry.js")],
  outfile: path.join(outDir, "sticky-editor.js"),
  bundle: true, format: "iife", minify: true, target: "chrome140", legalComments: "none",
  metafile: true, logLevel: "warning",
});

// the packages that went into the bundle, from the files esbuild read
const pkgs = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  const m = input.replace(/\\/g, "/").match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g);
  if (!m) continue;
  const rel = m.join("").replace(/\/$/, "");
  pkgs.set(rel, path.join(root, ...rel.split("/")));
}
const LICENSE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;
const notices = [...pkgs].sort(([a], [b]) => a.localeCompare(b)).map(([rel, dir]) => {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const file = fs.readdirSync(dir).find(f => LICENSE.test(f));
  const text = file ? fs.readFileSync(path.join(dir, file), "utf8").trim() : `License: ${pkg.license || "see package"}`;
  return `${pkg.name} ${pkg.version} (${pkg.license || "unknown"})\n${"-".repeat(60)}\n${text}\n`;
});
const head = "Third-party software bundled in renderer/vendor/sticky-editor.js (Islet-zh-TW desktop sticky notes).\n" +
  "Built by scripts/build-editor.js from the versions in package-lock.json.\n\n";
fs.writeFileSync(path.join(outDir, "THIRD-PARTY-NOTICES.txt"), (head + notices.join("\n")).replace(/\r?\n/g, "\r\n"));
const size = fs.statSync(path.join(outDir, "sticky-editor.js")).size;
console.log(`sticky-editor.js ${(size / 1024).toFixed(0)} KB, ${pkgs.size} packages: ${[...pkgs.keys()].join(", ")}`);
