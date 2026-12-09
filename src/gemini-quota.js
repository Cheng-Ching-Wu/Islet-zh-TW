const fs = require("node:fs/promises");
const path = require("node:path");
const { readValue } = require("./leveldb-value");

const URL = "https://gemini.google.com/usage";
const EXTENSION_ID = "mifadmaooficlgmnnmocbngbgejmppfd";
const EXTENSION_URL = `https://chromewebstore.google.com/detail/gemini-usage-extension/${EXTENSION_ID}`;
const EXTENSION_KEY = "gemini_ext_usage_snapshot";
const LABELS = new Map([
  ["current usage", "current"], ["目前用量", "current"],
  ["weekly cap", "weekly"], ["weekly limit", "weekly"], ["每週上限", "weekly"],
]);

function parse(text, at = Date.now()) {
  if (typeof text !== "string" || text.length > 12_000) return null;
  const lines = text.normalize("NFKC").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const sections = [];
  for (const line of lines) {
    const key = LABELS.get(line.toLowerCase());
    if (key) sections.push({ key, lines: [] });
    else if (sections.length && sections.at(-1).lines.length < 6) sections.at(-1).lines.push(line);
  }
  const metrics = {};
  for (const { key, lines: body } of sections) {
    const text = body.join("\n");
    const used = text.match(/已使用\s*(\d{1,3}(?:\.\d+)?)\s*%/) || text.match(/(?:^|\n)(\d{1,3}(?:\.\d+)?)\s*%\s+used\b/i);
    const pct = used ? Number(used[1]) : NaN;
    if (!(pct >= 0 && pct <= 100)) continue;
    const reset = text.match(/^(?:重設時間|重設於|resets?\b)\s*:?\s*([^\n]{1,80})$/im)?.[1]?.trim() || "";
    metrics[key] = { pct, reset };
  }
  return Object.keys(metrics).length ? { at, metrics } : null;
}

const chromeProfile = value => typeof value === "string" && /^(?:Default|Profile \d{1,6})$/.test(value);
const chromeRoot = () => process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "User Data") : "";
const installed = async (root, profile) => (await fs.stat(path.join(root, profile, "Extensions", EXTENSION_ID)).catch(() => null))?.isDirectory();

async function extensionProfiles(root = chromeRoot()) {
  if (!root) return [];
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const profiles = entries.filter(entry => entry.isDirectory() && chromeProfile(entry.name)).map(entry => entry.name);
  const available = await Promise.all(profiles.map(async profile => await installed(root, profile) ? profile : null));
  return available.filter(Boolean).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

function parseExtension(value, now = Date.now()) {
  if (!Number.isSafeInteger(value?.fetchedAt) || value.fetchedAt <= 0 || value.fetchedAt > now + 5 * 60_000) return null;
  const metrics = {};
  for (const key of ["current", "weekly"]) {
    const raw = value[`${key}Usage`];
    const pct = typeof raw === "number" || (typeof raw === "string" && /^\d{1,3}(?:\.\d+)?$/.test(raw)) ? Number(raw) : NaN;
    if (!(pct >= 0 && pct <= 100)) continue;
    const reset = value[`${key}Reset`], resetsAt = value[`${key}ResetAt`];
    metrics[key] = {
      pct,
      reset: typeof reset === "string" ? reset.trim().slice(0, 80) : "",
      resetsAt: Number.isSafeInteger(resetsAt) && resetsAt > 0 ? resetsAt : null,
    };
  }
  return Object.keys(metrics).length ? { source: "chrome", at: value.fetchedAt, metrics } : null;
}

async function readExtension(profile, root = chromeRoot()) {
  if (!root || !chromeProfile(profile) || !await installed(root, profile)) return { status: "missing" };
  const dir = path.join(root, profile, "Local Extension Settings", EXTENSION_ID);
  try {
    const cached = await readValue(dir, EXTENSION_KEY);
    if (!cached) return { status: "waiting" };
    const snapshot = parseExtension(JSON.parse(cached.toString("utf8")));
    return snapshot ? { status: "ready", snapshot } : { status: "unavailable" };
  } catch (e) {
    if (e.code === "ENOENT" && !await fs.stat(path.join(dir, "CURRENT")).catch(() => null)) return { status: "waiting" };
    return { status: "unavailable" };
  }
}

module.exports = { URL, EXTENSION_URL, parse, chromeProfile, extensionProfiles, parseExtension, readExtension };
