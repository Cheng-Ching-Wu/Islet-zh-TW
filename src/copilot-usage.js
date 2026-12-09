const fs = require("node:fs");
const { writeAtomic } = require("./todos");

const TOKEN_PAGE = "https://github.com/settings/personal-access-tokens/new?name=Islet+Copilot+usage&plan=read";
const POLL_MS = 15 * 60_000;
const RETRY_MS = 5 * 60_000;
const API_ROOT = "https://api.github.com";
const API_VERSION = "2026-03-10";
const tokenPattern = /^github_pat_[A-Za-z0-9_]{20,244}$/;
const loginPattern = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const isCredits = value => Number.isFinite(value) && value >= 0;

function billingMonth(now) {
  const date = new Date(now);
  const year = date.getUTCFullYear(), month = date.getUTCMonth() + 1;
  return { year, month, resetsAt: Date.UTC(year, month, 1) };
}

function parseUsage(report, period, at) {
  if (!Array.isArray(report?.usageItems)) return null;
  if (report.timePeriod?.year !== undefined && report.timePeriod.year !== period.year) return null;
  if (report.timePeriod?.month !== undefined && report.timePeriod.month !== period.month) return null;
  const rows = report.usageItems.filter(row => /^(?:github )?copilot(?: ai credits)?$/i.test(row?.product));
  if (!rows.every(row => /^(?:ai[ -])?credits?$/i.test(row.unitType) && isCredits(row.grossQuantity))) return null;
  const credits = rows.reduce((sum, row) => sum + row.grossQuantity, 0);
  return Number.isFinite(credits) ? { at, resetsAt: period.resetsAt, credits, reported: rows.length > 0 } : null;
}

function readAccount(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (typeof value?.encryptedToken !== "string" || !value.encryptedToken || !loginPattern.test(value.login || "")) return null;
    const s = value.snapshot;
    const snapshot = Number.isFinite(s?.at) && Number.isFinite(s.resetsAt) && isCredits(s.credits) && typeof s.reported === "boolean"
      ? { at: s.at, resetsAt: s.resetsAt, credits: s.credits, reported: s.reported } : null;
    return { login: value.login, encryptedToken: value.encryptedToken, snapshot };
  } catch { return null; }
}

function create({ file, storage, fetcher = fetch, clock = Date.now }) {
  let account = readAccount(file);
  let status = account?.snapshot ? "ready" : "idle";
  let nextAt = 0, limitedUntil = 0;
  let revision = 0, refreshing = false, connecting = false;
  const view = () => ({ connected: !!account, login: account?.login, snapshot: account?.snapshot, status });
  const result = error => ({ ...view(), error });

  async function get(endpoint, token) {
    try {
      const response = await fetcher(`${API_ROOT}${endpoint}`, {
        headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": API_VERSION, "User-Agent": "Islet-zh-TW" },
        redirect: "error", signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) return { value: await response.json() };
      const retry = response.headers.get("retry-after");
      const exhausted = response.headers.get("x-ratelimit-remaining") === "0";
      if (response.status === 429 || (response.status === 403 && (retry || exhausted))) {
        const now = clock();
        const retryAt = retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry || "");
        const reset = exhausted && Number(response.headers.get("x-ratelimit-reset")) * 1000;
        return { error: "limited", retryAt: Math.max(now + 60_000, retryAt || 0, reset || 0) };
      }
      if (response.status === 401 || response.status === 403) return { error: "unauthorized" };
      if (response.status === 404) return { error: "unavailable" };
      return { error: "network" };
    } catch { return { error: "network" }; }
  }

  async function fetchUsage(login, token) {
    const period = billingMonth(clock());
    const response = await get(`/users/${encodeURIComponent(login)}/settings/billing/ai_credit/usage?year=${period.year}&month=${period.month}`, token);
    if (response.error) return response;
    const at = clock();
    if (at >= period.resetsAt) return { error: "network" }; // a request crossed a month boundary
    const snapshot = parseUsage(response.value, period, at);
    return snapshot ? { snapshot } : { error: "unavailable" };
  }

  function save(next) {
    writeAtomic(file, JSON.stringify(next));
    account = next;
    status = "ready";
    limitedUntil = 0;
    nextAt = clock() + POLL_MS;
  }

  async function connect(input) {
    const token = typeof input === "string" ? input.trim() : "";
    if (!tokenPattern.test(token)) return result("invalidToken");
    if (!storage?.isEncryptionAvailable()) return result("storage");
    if (connecting) return result("busy");
    if (clock() < limitedUntil) return result("limited");
    connecting = true;
    const id = ++revision;
    try {
      const identity = await get("/user", token);
      const login = identity.value?.login;
      const report = identity.error ? identity
        : typeof login === "string" && loginPattern.test(login) ? await fetchUsage(login, token) : { error: "unavailable" };
      if (id !== revision) return view();
      if (report.error) {
        if (report.retryAt) limitedUntil = report.retryAt;
        return result(report.error);
      }
      save({ login, encryptedToken: storage.encryptString(token).toString("base64"), snapshot: report.snapshot });
      return view();
    } catch { return result("storage"); }
    finally { connecting = false; }
  }

  async function refresh(force = false) {
    const now = clock();
    if (!account || connecting || refreshing) return null;
    if (now < limitedUntil) return force ? result("limited") : null;
    if (!force && now < nextAt && !(account.snapshot?.resetsAt <= now && status === "ready")) return null;
    const id = revision;
    refreshing = true;
    try {
      let token;
      try { token = storage.decryptString(Buffer.from(account.encryptedToken, "base64")); }
      catch { status = "storage"; nextAt = now + POLL_MS; return view(); }
      const report = await fetchUsage(account.login, token);
      if (id !== revision) return null;
      if (!report.error) save({ ...account, snapshot: report.snapshot });
      else {
        status = report.error;
        limitedUntil = report.retryAt || 0;
        nextAt = status === "unauthorized" ? Infinity : Math.max(clock() + RETRY_MS, limitedUntil);
      }
      return view();
    } catch { status = "storage"; nextAt = now + POLL_MS; return view(); }
    finally { refreshing = false; }
  }

  function disconnect() {
    try { fs.rmSync(file, { force: true }); }
    catch { return result("storage"); }
    revision++;
    account = null;
    status = "idle";
    nextAt = 0;
    limitedUntil = 0;
    return view();
  }

  return { view, connect, refresh, disconnect };
}

module.exports = { create, billingMonth, parseUsage, TOKEN_PAGE };
