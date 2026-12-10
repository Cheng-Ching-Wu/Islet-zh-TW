// Dev panel, Git tab (zh-TW fork): the local projects you added, and their commit graph.
// The list lives in userData/dev-projects.json. git only ever runs in a folder from that list or one an
// agent session reported (knownCwds), never in a path the notch page made up.
const fs = require("fs");
const path = require("path");
const gitGraph = require("./git-graph");

const MAX = 30, PAGE = 200, MOST = 2000, QUIET = 400, FILES = 100, DIFF_LINES = 500, NEW_FILE = 200 * 1024;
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

// a path git printed, relative to the project: it has to stay inside the project folder
function inside(cwd, p) {
  if (typeof p !== "string" || !p || p.length > 1000 || path.isAbsolute(p) || p.includes("\0")) return false;
  const full = path.resolve(cwd, p);
  return full.toLowerCase().startsWith(path.resolve(cwd).toLowerCase() + path.sep);
}

// an untracked file's text as one hunk of added lines (binary or too large: say so instead)
function untracked(cwd, file, read = fs.readFileSync) {
  let buf;
  try { buf = read(path.resolve(cwd, file)); } catch { return { hunks: [], binary: false, truncated: false, missing: true }; }
  if (buf.subarray(0, 8000).includes(0)) return { hunks: [], binary: true, truncated: false };
  const big = buf.length > NEW_FILE;
  const text = buf.subarray(0, NEW_FILE).toString("utf8").replace(/\r?\n$/, "");
  const lines = text ? text.split(/\r?\n/) : [];
  const shown = lines.slice(0, DIFF_LINES);
  return { hunks: shown.length ? [{ head: `@@ -0,0 +1,${lines.length} @@`, lines: shown.map((t, i) => ({ t: "+", a: 0, b: i + 1, text: t })) }] : [],
    binary: false, truncated: big || lines.length > DIFF_LINES, untracked: true };
}

// `git for-each-ref --format=%(refname)` -> the branches to filter by: local first, then remote ones
// (a remote's HEAD pointer is left out). ref is the full name, which is what git log is given.
function parseBranches(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const ref = line.trim();
    if (ref.startsWith("refs/heads/")) out.push({ ref, name: ref.slice(11), kind: "branch" });
    else if (ref.startsWith("refs/remotes/") && !ref.endsWith("/HEAD")) out.push({ ref, name: ref.slice(13), kind: "remote" });
  }
  return [...out.filter(b => b.kind === "branch"), ...out.filter(b => b.kind === "remote")];
}

// --no-optional-locks: the panel's own `git status` must not rewrite .git/index, or the watcher below
// would see that and refresh again, forever
const GIT = ["--no-optional-locks", "-c", "core.quotepath=false", "-c", "color.ui=false", "-c", "log.showSignature=false"];

// register the IPC. runOut(cmd, args, opts) -> stdout or null (main.js's execFile wrapper);
// parseStatus: dev-tools.parseGit; known(): the agent-reported folders
function register({ app, ipcMain, dialog, runOut, parseStatus, known, saveResult }) {
  const dir = () => app.getPath("userData");
  let list = load(dir());
  const view = () => ({ saved: list, agents: [...known()].filter(c => typeof c === "string" && c && path.isAbsolute(c)).map(c => ({ path: path.resolve(c), name: path.basename(c) })) });
  const store = next => saveResult("dev-projects", () => { list = save(dir(), next); return view(); });

  ipcMain.handle("gitProjects", () => view());

  // auto-refresh: watch the shown project's .git folder (HEAD, index, refs, packed-refs) and tell the
  // page, at most once per QUIET ms. One project at a time; gitWatch(null) stops it.
  let watching = null;
  const unwatch = () => { if (!watching) return; clearTimeout(watching.timer); for (const w of watching.watchers) { try { w.close(); } catch {} } watching = null; };
  ipcMain.handle("gitWatch", async (e, folder) => {
    unwatch();
    const cwd = folder && allowed(folder, list, known());
    if (!cwd) return { ok: !folder };
    const gitDir = ((await runOut("git", [...GIT, "rev-parse", "--absolute-git-dir"], { cwd })) || "").trim();
    if (!gitDir || !path.isAbsolute(gitDir)) return { ok: false };
    const me = { cwd, timer: null, watchers: [] };
    const sender = e.sender;
    // lock files come and go during every git command; the top-level folders (objects, refs, logs...)
    // only say "something inside changed", and refs has its own watcher
    const poke = top => (_, name) => {
      if (watching !== me || (name && (/\.lock$/.test(String(name)) || (top && /^(objects|refs|logs|hooks|info)$/.test(String(name)))))) return;
      clearTimeout(me.timer);
      me.timer = setTimeout(() => { if (watching === me && !sender.isDestroyed()) sender.send("gitChanged", cwd); }, QUIET);
    };
    watching = me;
    for (const [p, opts, top] of [[gitDir, {}, true], [path.join(gitDir, "refs"), { recursive: true }, false]]) {
      try { const w = fs.watch(p, opts, poke(top)); w.on("error", () => {}); me.watchers.push(w); } catch {}
    }
    sender.once?.("destroyed", () => { if (watching === me) unwatch(); });
    return { ok: me.watchers.length > 0 };
  });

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

  // one file's changes: in a commit (against its first parent), or sha "WIP" for the uncommitted ones
  // (against HEAD). An untracked file has no diff yet: its text is shown as all new lines.
  ipcMain.handle("gitDiff", async (_, folder, sha, file, from) => {
    const cwd = allowed(folder, list, known());
    if (!cwd) return { error: "not-allowed" };
    const paths = [file, from].filter(p => p !== undefined && p !== null && p !== "");
    if (!paths.length || !paths.every(p => inside(cwd, p))) return { error: "bad-path" };
    if (sha === "WIP") {
      const out = await runOut("git", ["--literal-pathspecs", ...GIT, "diff", "-M", "HEAD", "--", ...paths], { cwd, maxBuffer: 8e6 });
      if (out === null) return { error: "failed" };
      if (out.trim()) return gitGraph.parseDiff(out, DIFF_LINES);
      return untracked(cwd, file);
    }
    if (typeof sha !== "string" || !/^[0-9a-f]{7,64}$/.test(sha)) return { error: "bad-sha" };
    const parents = ((await runOut("git", [...GIT, "rev-list", "--parents", "-n", "1", sha, "--"], { cwd })) || "").trim().split(" ").slice(1);
    const range = parents.length ? [parents[0], sha] : ["--root", sha];
    const out = await runOut("git", ["--literal-pathspecs", ...GIT, "diff-tree", "--no-commit-id", "-r", "-p", "-M", ...range, "--", ...paths], { cwd, maxBuffer: 8e6 });
    return out === null ? { error: "failed" } : gitGraph.parseDiff(out, DIFF_LINES);
  });

  // opts.branch: a full ref name from the result's branches, to show only that branch's history;
  // opts.limit: how many commits (an auto-refresh reloads as many as were already shown)
  ipcMain.handle("gitGraph", async (_, folder, skip = 0, opts = {}) => {
    const cwd = allowed(folder, list, known());
    if (!cwd) return { error: "not-allowed" };
    const from = Number.isInteger(skip) && skip > 0 ? skip : 0;
    const count = Number.isInteger(opts?.limit) && opts.limit > 0 ? Math.min(opts.limit, MOST) : PAGE;
    const branches = parseBranches(await runOut("git", [...GIT, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"], { cwd }));
    const want = typeof opts?.branch === "string" && opts.branch ? branches.find(b => b.ref === opts.branch) : null;
    if (opts?.branch && !want) return { error: "no-branch" };
    const [status, log, remotes] = await Promise.all([
      runOut("git", [...GIT, "status", "--porcelain=v2", "--branch"], { cwd }),
      runOut("git", [...GIT, "log", ...(want ? [want.ref] : ["--all"]), "--topo-order", `--skip=${from}`, "-n", String(count + 1), `--format=${gitGraph.FORMAT}`, "--"], { cwd }),
      runOut("git", [...GIT, "remote"], { cwd }),
    ]);
    if (status === null) return { error: "not-a-repo" };
    const names = (remotes || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    // a repository with no commits yet has no log: an empty graph, not an error
    const commits = gitGraph.parseLog(log || "", names.length ? names : undefined);
    if (list.some(p => key(p.path) === key(cwd))) { try { list = save(dir(), touched(list, cwd, Date.now())); } catch {} }
    return { path: cwd, name: path.basename(cwd), status: parseStatus(status), remotes: names, branches, branch: want ? want.ref : "", commits: commits.slice(0, count), more: commits.length > count, skip: from };
  });
}

module.exports = { register, load, save, clean, added, removed, touched, allowed, inside, untracked, parseBranches, MAX, PAGE };
