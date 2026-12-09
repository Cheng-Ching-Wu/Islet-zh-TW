const fs = require("node:fs/promises");
const path = require("node:path");

const RECENT_MS = 30 * 60_000;
const WORKING_MS = 60_000;
const MAX_BYTES = 8 * 1024 * 1024;
const ACTIVE_TOOLS = new Set(["validating", "scheduled", "executing", "awaiting_approval"]);

function parseJson(line) {
  try { return JSON.parse(line); } catch { return null; }
}

function message(record) {
  if (!["user", "gemini", "error"].includes(record?.type) || typeof record.id !== "string") return null;
  const time = Date.parse(record.timestamp);
  if (!Number.isFinite(time)) return null;
  const tools = new Set(Array.isArray(record.toolCalls) ? record.toolCalls.filter(t => ACTIVE_TOOLS.has(t?.status)).map(t => t.id) : []);
  return { id: record.id, type: record.type, time, tools };
}

function parseSession(text, jsonl) {
  const lines = jsonl ? text.split("\n") : [text];
  const meta = parseJson(lines[0]);
  if (typeof meta?.sessionId !== "string" || !meta.sessionId || meta.kind === "subagent") return null;
  let messages = Array.isArray(meta.messages) ? meta.messages.map(message).filter(Boolean) : [];
  for (const line of lines.slice(1)) {
    const record = parseJson(line);
    const next = message(record);
    if (next) { messages.push(next); continue; }
    if (record?.$set?.kind === "subagent") return null;
    if (Array.isArray(record?.$set?.messages)) messages = record.$set.messages.map(message).filter(Boolean);
    const rewind = typeof record?.$rewindTo === "string" ? messages.findIndex(m => m.id === record.$rewindTo) : -1;
    if (rewind !== -1) messages.length = rewind + 1;
    const patch = record?.$patch;
    if (!patch) continue;
    if (Array.isArray(patch.removeIds)) {
      const removed = new Set(patch.removeIds);
      messages = messages.filter(m => !removed.has(m.id));
    }
    if (Array.isArray(patch.orderIds)) {
      const order = new Map(patch.orderIds.map((id, index) => [id, index]));
      messages.sort((a, b) => (order.get(a.id) ?? -1) - (order.get(b.id) ?? -1));
    }
    for (const update of [patch, ...(Array.isArray(patch.updates) ? patch.updates : [])]) {
      if (!Array.isArray(update?.toolCalls)) continue;
      const target = messages.find(m => m.id === update.id);
      if (target) for (const t of update.toolCalls) if (t?.result != null) target.tools.delete(t.id);
    }
  }
  const last = messages.at(-1);
  if (!last) return null;
  return { id: meta.sessionId, time: last.time, pending: last.type === "user" || last.tools.size > 0 };
}

function create(root) {
  let checkedAt = -Infinity, files = [], cached = new Map();
  return async function recent(now = Date.now()) {
    if (now - checkedAt >= 5000) {
      checkedAt = now;
      const projects = (await fs.readdir(root, { withFileTypes: true }).catch(() => [])).filter(d => d.isDirectory());
      const groups = await Promise.all(projects.map(async dir => {
        const folder = path.join(root, dir.name, "chats");
        const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
        return entries.filter(e => e.isFile() && /^session-.+\.jsonl?$/.test(e.name)).map(e => ({ file: path.join(folder, e.name), project: dir.name }));
      }));
      files = groups.flat();
    }
    const candidates = [];
    for (let i = 0; i < files.length; i += 48) {
      const batch = await Promise.all(files.slice(i, i + 48).map(async entry => {
        const stat = await fs.stat(entry.file).catch(() => null);
        return stat && stat.size <= MAX_BYTES && now - stat.mtimeMs < RECENT_MS ? { ...entry, stat } : null;
      }));
      candidates.push(...batch.filter(Boolean));
    }
    const previous = cached;
    cached = new Map();
    const recent = candidates.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs).slice(0, 10);
    const sessions = await Promise.all(recent.map(async ({ file, project, stat }) => {
      const hit = previous.get(file);
      const session = hit?.size === stat.size && hit.mtime === stat.mtimeMs && hit.ino === stat.ino ? hit.session
        : parseSession(await fs.readFile(file, "utf8").catch(() => ""), file.endsWith(".jsonl"));
      cached.set(file, { size: stat.size, mtime: stat.mtimeMs, ino: stat.ino, session });
      if (!session || (session.pending && now - session.time >= WORKING_MS)) return null;
      return { ...session, project, status: session.pending ? "working" : "done" };
    }));
    return sessions.filter(s => s && now - s.time < RECENT_MS);
  };
}

module.exports = { create, parseSession };
