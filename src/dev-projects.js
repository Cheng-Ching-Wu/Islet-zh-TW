// Dev panel, Git tab (zh-TW fork): the local projects you added, and their commit graph.
// The list lives in userData/dev-projects.json. git only ever runs in a folder from that list or one an
// agent session reported (knownCwds), never in a path the notch page made up.
const fs = require("fs");
const path = require("path");
const gitGraph = require("./git-graph");

const MAX = 30, PAGE = 200, FILES = 100;
const key = p => path.resolve(p).toLowerCase();
const file = dir => path.join(dir, "dev-projects.json");

// a stored entry: an absolute folder path, a name for the menu, and when it was last opened
function clean(p) {
  if (!p || typeof p.path !== "string" || !path.isAbsolute(p.path)) return null;
  const full = path.resolve(p.path);
  return { path: full, name: String(p.name || path.basename(full)).slice(0, 60), last: Number(p.last) || 0 };
}

function load(dir) {
  try {
    const list = JSON.parse(fs.readFileSync(file(dir), "utf8"));
    return dedupe(Array.isArray(list) ? list.map(clean).filter(Boolean) : []);
  } catch { return []; }
}

function dedupe(list) {
  const seen = new Set();
  return list.filter(p => !seen.has(key(p.path)) && seen.add(key(p.path))).slice(0, MAX);
}

// write to a temp file and rename it over the old one, so a failed save keeps the old list
function save(dir, list) {
  const out = dedupe(list.map(clean).filter(Boolean));
  const f = file(dir), tmp = f + ".tmp";
  try { fs.writeFileSync(tmp, JSON.stringify(out, null, 1)); fs.renameSync(tmp, f); }
  catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
  return out;
}

// add (or move to the top) a folder, newest first
const added = (list, folder, now) => [{ path: folder, name: path.basename(folder), last: now }, ...list.filter(p => key(p.path) !== key(folder))];
const removed = (list, folder) => list.filter(p => key(p.path) !== key(folder));
const touched = (list, folder, now) => list.map(p => (key(p.path) === key(folder) ? { ...p, last: now } : p));

// may git run here? Only in a listed or agent-reported folder that still exists
function allowed(folder, list, known, stat = fs.statSync) {
  if (typeof folder !== "string" || !folder || !path.isAbsolute(folder)) return null;
  const k = key(folder);
  if (!list.some(p => key(p.path) === k) && ![...known].some(c => typeof c === "string" && c && key(c) === k)) return null;
  try { return stat(folder).isDirectory() ? path.resolve(folder) : null; } catch { return null; }
}

const GIT = ["-c", "core.quotepath=false", "-c", "color.ui=false", "-c", "log.showSignature=false"];

// register the IPC. runOut(cmd, args, opts) -> stdout or null (main.js's execFile wrapper);
// parseStatus: dev-tools.parseGit; known(): the agent-reported folders
function register({ app, ipcMain, dialog, runOut, parseStatus, known, saveResult }) {
  const dir = () => app.getPath("userData");
  let list = load(dir());
  const view = () => ({ saved: list, agents: [...known()].filter(c => typeof c === "string" && c && path.isAbsolute(c)).map(c => ({ path: path.resolve(c), name: path.basename(c) })) });
  const store = next => saveResult("dev-projects", () => { list = save(dir(), next); return view(); });

  ipcMain.handle("gitProjects", () => view());

  // pick a folder; it must be inside a git repository, and the repository's top folder is what's added
  ipcMain.handle("gitProjectAdd", async () => {
    const r = await dialog.showOpenDialog({ title: "Islet", properties: ["openDirectory"] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, value: view(), cancelled: true };
    const top = await runOut("git", [...GIT, "rev-parse", "--show-toplevel"], { cwd: r.filePaths[0] });
    if (!top || !top.trim()) return { ok: false, error: "not-a-repo" };
    const folder = path.resolve(top.trim());
    const saved = store(added(list, folder, Date.now()));
    return saved.ok ? { ...saved, chosen: folder } : saved;
  });

  ipcMain.handle("gitProjectRemove", (_, folder) => (typeof folder === "string" ? store(removed(list, folder)) : { ok: false, error: "bad-path" }));

  // the graph of one project: status for the top row, then a page of commits from all branches
  // one commit: its whole message and the files it changed (a merge: against its first parent)
  ipcMain.handle("gitCommit", async (_, folder, sha) => {
    const cwd = allowed(folder, list, known());
    if (!cwd) return { error: "not-allowed" };
    if (typeof sha !== "string" || !/^[0-9a-f]{7,64}$/.test(sha)) return { error: "bad-sha" };
    const show = await runOut("git", [...GIT, "show", "-s", `--format=${gitGraph.DETAIL}`, sha, "--"], { cwd });
    const detail = gitGraph.parseDetail(show);
    if (!detail) return { error: "not-found" };
    const parents = ((await runOut("git", [...GIT, "rev-list", "--parents", "-n", "1", sha, "--"], { cwd })) || "").trim().split(" ").slice(1);
    const range = parents.length ? [parents[0], sha] : ["--root", sha];
    const names = await runOut("git", [...GIT, "diff-tree", "--no-commit-id", "-r", "-M", "--name-status", ...range, "--"], { cwd });
    const files = gitGraph.parseNameStatus(names);
    return { ...detail, parents, files: files.slice(0, FILES), more: Math.max(0, files.length - FILES) };
  });

  ipcMain.handle("gitGraph", async (_, folder, skip = 0) => {
    const cwd = allowed(folder, list, known());
    if (!cwd) return { error: "not-allowed" };
    const from = Number.isInteger(skip) && skip > 0 ? skip : 0;
    const [status, log, remotes] = await Promise.all([
      runOut("git", [...GIT, "status", "--porcelain=v2", "--branch"], { cwd }),
      runOut("git", [...GIT, "log", "--all", "--topo-order", `--skip=${from}`, "-n", String(PAGE + 1), `--format=${gitGraph.FORMAT}`], { cwd }),
      runOut("git", [...GIT, "remote"], { cwd }),
    ]);
    if (status === null) return { error: "not-a-repo" };
    const names = (remotes || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    // a repository with no commits yet has no log: an empty graph, not an error
    const commits = gitGraph.parseLog(log || "", names.length ? names : undefined);
    if (list.some(p => key(p.path) === key(cwd))) { try { list = save(dir(), touched(list, cwd, Date.now())); } catch {} }
    return { path: cwd, name: path.basename(cwd), status: parseStatus(status), remotes: names, commits: commits.slice(0, PAGE), more: commits.length > PAGE, skip: from };
  });
}

module.exports = { register, load, save, clean, added, removed, touched, allowed, MAX, PAGE };
