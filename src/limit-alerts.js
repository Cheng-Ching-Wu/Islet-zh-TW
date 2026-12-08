// Plan-limit alerts (zh-TW fork): checks an agent's 5-hour and weekly limits every few minutes, even with
// the AI panel closed, and reports the first time a window passes 80% and again at 95%.
// Each window alerts at most once per level; a new window (resetsAt moved on) starts over.
// The limits come from a reader passed in, e.g. the Codex session logs (usage.codexLimits), so this module
// makes no network request of its own.
const fs = require("fs");
const path = require("path");

const LEVELS = [80, 95];
const KEYS = ["session", "week"];
const FIRST_MS = 20 * 1000, EVERY_MS = 5 * 60 * 1000;
const SAME_WINDOW_MS = 10 * 60 * 1000; // resetsAt can drift a little between log lines of the same window

// state: { [key]: { resetsAt, level } } -> the next state and the alerts to show
function decide(state, limits, now = Date.now()) {
  const next = { ...state }, alerts = [];
  for (const key of KEYS) {
    const w = limits?.[key];
    if (!w || !Number.isFinite(w.pct)) continue;
    if (w.resetsAt && w.resetsAt <= now) continue; // the window already rolled over: this number is stale
    const prev = state?.[key];
    const level = LEVELS.filter(l => w.pct >= l).pop() || 0;
    const same = prev && (w.resetsAt && prev.resetsAt ? Math.abs(w.resetsAt - prev.resetsAt) < SAME_WINDOW_MS : w.pct >= prev.level);
    const had = same ? prev.level : 0;
    next[key] = { resetsAt: w.resetsAt || null, level: Math.max(had, level) };
    if (level > had) alerts.push({ key, level, pct: w.pct, resetsAt: w.resetsAt || null });
  }
  return { state: next, alerts };
}

function create(file, read, onAlert) {
  let timer = null, first = null, generation = 0;
  const load = () => { try { const s = JSON.parse(fs.readFileSync(file, "utf8")); return s && typeof s === "object" ? s : {}; } catch { return {}; } };
  async function check(gen) {
    const limits = await read().catch(() => null);
    if (gen !== generation || !limits) return;
    const d = decide(load(), limits);
    try { fs.writeFileSync(file, JSON.stringify(d.state)); } catch (e) { console.warn("limit-alerts save", e.message); }
    for (const a of d.alerts) onAlert(a);
  }
  return {
    check: () => check(generation),
    start() {
      this.stop();
      const gen = generation;
      first = setTimeout(() => check(gen), FIRST_MS);
      timer = setInterval(() => check(gen), EVERY_MS);
    },
    stop() { generation++; clearTimeout(first); clearInterval(timer); },
  };
}

module.exports = { LEVELS, decide, create, file: (dir, agent) => path.join(dir, `${agent}-limit-alerts.json`) };
