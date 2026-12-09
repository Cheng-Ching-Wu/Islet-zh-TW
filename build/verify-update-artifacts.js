// Validate the files that the Windows updater and portable download consume.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { createRequire } = require("node:module");
const { load } = createRequire(require.resolve("electron-updater"))("js-yaml");
const { PORTABLE_ASSET } = require("../src/app-updates");

const SETUP = "Islet-zh-TW-Setup-x64.exe";
const digest = (file, algorithm, encoding) => new Promise((resolve, reject) => {
  const hash = createHash(algorithm), input = fs.createReadStream(file);
  input.on("data", bytes => hash.update(bytes));
  input.on("end", () => resolve(hash.digest(encoding)));
  input.on("error", reject);
});

async function verify(dir, version, { signed = false } = {}) {
  const read = file => fs.readFileSync(path.join(dir, file), "utf8");
  const manifest = load(read("latest.yml"));
  const setup = path.join(dir, SETUP);
  const size = fs.statSync(setup).size;
  const sha512 = await digest(setup, "sha512", "base64");
  const file = manifest?.files?.find(entry => entry.url === SETUP);
  if (manifest?.version !== version || manifest.path !== SETUP || manifest.sha512 !== sha512 ||
      !file || file.sha512 !== sha512 || file.size !== size || !size) throw new Error("latest.yml does not match the installer and version");
  if (!fs.statSync(path.join(dir, SETUP + ".blockmap")).size) throw new Error("The installer blockmap is empty");
  const checksums = read("SHA256SUMS.txt").replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const asset of [SETUP, PORTABLE_ASSET, SETUP + ".blockmap", "latest.yml"]) {
    const expected = await digest(path.join(dir, asset), "sha256", "hex");
    if (!checksums.some(line => line.trim().split(/\s+/, 2).join(" ") === `${expected} ${asset}`)) {
      throw new Error(`SHA256SUMS.txt does not match ${asset}`);
    }
  }
  if (signed) {
    const { publisherName } = load(read("win-unpacked/resources/app-update.yml"));
    const names = Array.isArray(publisherName) ? publisherName : [publisherName];
    if (!names.some(name => typeof name === "string" && name.trim())) throw new Error("The signed build must pin a publisher for updates");
  }
}

module.exports = { verify };
if (require.main === module) {
  verify(process.argv[2] || "dist", require("../package.json").version, { signed: process.argv.includes("--signed") })
    .then(() => console.log("Verified Windows update metadata and release hashes"))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
