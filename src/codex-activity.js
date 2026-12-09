const fs = require("node:fs/promises");
const path = require("node:path");

const RECENT_MS = 30 * 60_000;
const HEAD_BYTES = 128 * 1024;
const TAIL_BYTES = 512 * 1024;
const MAX_TAIL_BYTES = 8 * 1024 * 1024;
const TURN_STATUS = new Map([
  ["task_started", "working"],
  ["task_complete", "done"],
  ["turn_aborted", "done"],
]);

function parseLine(line) {
  try { return JSON.parse(line); } catch { return null; }
}

function parseRollout(head, tail) {
  const first = parseLine(head.split("\n", 1)[0]);
  if (first?.type !== "session_meta") return null;
  const meta = first.payload;
  if (typeof meta?.id !== "string" || !/^[\da-f-]{36}$/i.test(meta.id)) return null;
  if (meta.source?.subagent || meta.thread_source === "subagent") return null;
  const cwd = typeof meta.cwd === "string" && path.isAbsolute(meta.cwd) ? meta.cwd : "";
  let latest = 0;
  for (const line of tail.split("\n").reverse()) {
    if (!line.includes('"event_msg"')) continue;
    const record = parseLine(line);
    const time = Date.parse(record?.timestamp);
    if (!Number.isFinite(time)) continue;
    latest = Math.max(latest, time);
    const status = record.type === "event_msg" && TURN_STATUS.get(record.payload?.type);
    if (status) return { id: meta.id, cwd, status, changedAt: time, time: status === "working" ? latest : time };
  }
  return null;
}

async function readRange(file, offset, length) {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, offset);
  return buffer.toString("utf8", 0, bytesRead);
}

function dayFolders(root, now) {
  return [0, 1].map(daysAgo => {
    const day = new Date(now);
    day.setDate(day.getDate() - daysAgo);
    return path.join(root, String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0"));
  });
}

function create(root) {
  const cache = new Map();
  return async function recent(now = Date.now()) {
    const groups = await Promise.all(dayFolders(root, now).map(async dir => {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      return entries.filter(e => e.isFile() && /^rollout-.+\.jsonl$/.test(e.name))
        .map(e => path.join(dir, e.name)).sort().reverse();
    }));
    const paths = groups.flat().slice(0, 32);
    const seen = new Set(paths);
    for (const file of cache.keys()) if (!seen.has(file)) cache.delete(file);
    const sessions = await Promise.all(paths.map(async file => {
      const saved = cache.get(file);
      try {
        const stat = await fs.stat(file);
        // Windows may leave the last-write time unchanged while Codex holds the file open.
        if (saved?.size === stat.size && saved.mtime === stat.mtimeMs && saved.ino === stat.ino) return saved.session;
        const handle = await fs.open(file, "r");
        let session;
        try {
          const head = await readRange(handle, 0, Math.min(stat.size, HEAD_BYTES));
          for (let length = TAIL_BYTES; length <= MAX_TAIL_BYTES; length *= 2) {
            const offset = Math.max(0, stat.size - length);
            let tail = stat.size <= HEAD_BYTES ? head : await readRange(handle, offset, stat.size - offset);
            if (offset) tail = tail.slice(tail.indexOf("\n") + 1);
            session = parseRollout(head, tail);
            if (session || !offset) break;
          }
          // A large tool output can fill the entire tail between two lifecycle events.
          if (!session && saved?.ino === stat.ino && saved.size < stat.size) session = saved.session;
        } finally { await handle.close(); }
        cache.set(file, { size: stat.size, mtime: stat.mtimeMs, ino: stat.ino, session });
        return session;
      } catch {
        cache.delete(file);
        return null;
      }
    }));
    return sessions.filter(s => s && now - s.time < RECENT_MS);
  };
}

function shouldUseRollout(session, hooked) {
  return !hooked || (session.status !== hooked.status && session.changedAt > hooked.at);
}

module.exports = { create, parseRollout, shouldUseRollout };
