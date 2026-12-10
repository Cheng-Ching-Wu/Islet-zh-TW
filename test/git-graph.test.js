// zh-TW fork: the Dev panel's Git Graph (src/git-graph.js, src/dev-projects.js)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { parseLog, parseRefs, layout, FORMAT, parseDetail, parseNameStatus, parseDiff } = require("../src/git-graph");
const projects = require("../src/dev-projects");

const rec = (sha, parents, refs = "", subject = "s", author = "A", time = 1700000000) => [sha, parents.join(" "), author, time, refs, subject].join("\x1f") + "\x1e";
const c = (sha, ...parents) => ({ sha, parents });

test("parseLog reads every field, and subjects with any character survive", () => {
  const text = rec("a".repeat(40), ["b".repeat(40), "c".repeat(40)], "HEAD -> main, tag: v1", "合併 | feat: a\tb", "Cheng", 1765000000) + "\n" + rec("b".repeat(40), [], "", "root");
  const [m, r] = parseLog(text);
  assert.deepStrictEqual(m.parents, ["b".repeat(40), "c".repeat(40)]);
  assert.strictEqual(m.subject, "合併 | feat: a\tb");
  assert.strictEqual(m.author, "Cheng");
  assert.strictEqual(m.time, 1765000000000);
  assert.deepStrictEqual(m.refs, [{ kind: "head", name: "main" }, { kind: "tag", name: "v1" }]);
  assert.deepStrictEqual(r.parents, []);
  assert.deepStrictEqual(parseLog(""), []);
  assert.deepStrictEqual(parseLog("garbage\x1fno\x1e"), []);
  assert.match(FORMAT, /%H%x1f%P/);
});

test("parseRefs tells local, remote and tag refs apart and drops remote HEAD pointers", () => {
  assert.deepStrictEqual(parseRefs("HEAD -> develop, origin/develop, origin/HEAD, feature/note-snap, tag: v0.4.1, upstream/main", ["origin", "upstream"]), [
    { kind: "head", name: "develop" }, { kind: "remote", name: "origin/develop" }, { kind: "branch", name: "feature/note-snap" },
    { kind: "tag", name: "v0.4.1" }, { kind: "remote", name: "upstream/main" },
  ]);
  assert.deepStrictEqual(parseRefs("origin/x", ["fork"]), [{ kind: "branch", name: "origin/x" }]); // not a remote of this repo
  assert.deepStrictEqual(parseRefs("HEAD"), []); // detached HEAD alone adds nothing
});

test("parseDetail keeps the whole message; parseNameStatus reads renames and drops scores", () => {
  const d = parseDetail(["f".repeat(40), "Cheng", "c@x", "1765000000", "feat: a\n\nbody line 1\nbody | 2\n\n"].join("\x1f"));
  assert.deepStrictEqual(d, { sha: "f".repeat(40), author: "Cheng", email: "c@x", time: 1765000000000, message: "feat: a\n\nbody line 1\nbody | 2" });
  assert.strictEqual(parseDetail("nope"), null);
  assert.deepStrictEqual(parseNameStatus("M\tsrc/a.js\nR087\told/b.js\tnew/b.js\nA\t中文.md\n\nwarning: x\nD\tgone.txt\r\n"), [
    { code: "M", file: "src/a.js" }, { code: "R", file: "new/b.js", from: "old/b.js" }, { code: "A", file: "中文.md" }, { code: "D", file: "gone.txt" },
  ]);
});

test("layout: a straight history stays in one lane", () => {
  const { rows, width } = layout([c("3", "2"), c("2", "1"), c("1")]);
  assert.strictEqual(width, 1);
  assert.deepStrictEqual(rows.map(r => r.lane), [0, 0, 0]);
  assert.deepStrictEqual(rows[0].to, [[0, 0]]);
  assert.deepStrictEqual(rows[2].to, []); // the root ends its lane
});

test("layout: a merge opens a lane for the second parent and closes it where the branch forked", () => {
  // M merges F into main; F and B both come from R
  const { rows, width } = layout([c("M", "B", "F"), c("F", "R"), c("B", "R"), c("R")]);
  assert.strictEqual(width, 2);
  assert.deepStrictEqual(rows.map(r => r.lane), [0, 1, 0, 0]);
  assert.deepStrictEqual(rows[0].to, [[0, 0], [0, 1]]);
  assert.deepStrictEqual(rows[1].through, [0]); // main passes by F
  assert.deepStrictEqual(rows[2].to, [[0, 0]]);
  assert.deepStrictEqual(rows[2].through, [1]);
  assert.deepStrictEqual(rows[3].from, [[0, 0], [1, 0]]); // both lanes meet at R
});

test("layout: an octopus merge, and branch tips that nothing points at yet", () => {
  const oct = layout([c("O", "a", "b", "c"), c("a", "r"), c("b", "r"), c("c", "r"), c("r")]);
  assert.strictEqual(oct.width, 3);
  assert.deepStrictEqual(oct.rows[0].to, [[0, 0], [0, 1], [0, 2]]);
  // two unrelated tips: the second takes a new lane
  const tips = layout([c("x", "r"), c("y", "r"), c("r")]);
  assert.deepStrictEqual(tips.rows.map(r => r.lane), [0, 1, 0]);
});

test("layout: lanes past the cap fold into one grey lane", () => {
  // 13 branch tips open at once, all forking from root
  const list = [...Array.from({ length: 13 }, (_, i) => c("t" + i, "root")), c("root")];
  const open = layout(list);
  assert.strictEqual(open.width, 13);
  assert.strictEqual(open.hidden, 0);
  const capped = layout(list, 10);
  assert.strictEqual(capped.width, 11);
  assert.strictEqual(capped.hidden, 3);
  assert.ok(capped.rows.every(r => r.lane <= 10 && r.through.every(l => l <= 10)));
  assert.deepStrictEqual(capped.rows.slice(10, 13).map(r => [r.lane, r.folded]), [[10, true], [10, true], [10, true]]);
});

test("project list: added goes first without duplicates; removed and touched match paths case-insensitively", () => {
  const a = path.resolve("C:/work/A"), b = path.resolve("C:/work/B");
  let list = projects.added([], a, 1);
  list = projects.added(list, b, 2);
  list = projects.added(list, a.toUpperCase(), 3);
  assert.deepStrictEqual(list.map(p => p.name.toLowerCase()), ["a", "b"]);
  assert.strictEqual(projects.removed(list, b.toLowerCase()).length, 1);
  assert.strictEqual(projects.touched(list, b, 9)[1].last, 9);
  assert.strictEqual(projects.clean({ path: "relative/x" }), null);
});

test("project list saves to userData and reads back only clean entries", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-gg-"));
  const a = path.join(dir, "repo");
  projects.save(dir, [{ path: a, name: "repo", last: 5 }, { path: "nope" }, { path: a }]);
  assert.deepStrictEqual(projects.load(dir), [{ path: a, name: "repo", last: 5 }]);
  fs.writeFileSync(path.join(dir, "dev-projects.json"), "{broken");
  assert.deepStrictEqual(projects.load(dir), []);
});

test("git runs only in a listed or agent-reported folder that exists", () => {
  const dir = path.resolve("C:/work/A"), agent = path.resolve("C:/work/agent");
  const isDir = () => ({ isDirectory: () => true });
  const list = [{ path: dir, name: "A", last: 0 }];
  assert.strictEqual(projects.allowed(dir.toLowerCase(), list, new Set(), isDir), path.resolve(dir.toLowerCase()));
  assert.strictEqual(projects.allowed(agent, list, new Set([agent]), isDir), agent);
  assert.strictEqual(projects.allowed(path.resolve("C:/Windows"), list, new Set([agent]), isDir), null);
  assert.strictEqual(projects.allowed("relative", list, new Set(), isDir), null);
  assert.strictEqual(projects.allowed(dir, list, new Set(), () => { throw new Error("gone"); }), null);
});

// ---- the panel, in a stand-in DOM ----
const vm = require("vm");
function panel(bridge, agentCwd = null) {
  const node = tag => {
    const el = { tag, kids: [], attrs: {}, hidden: false, textContent: "", className: "", disabled: false, style: {} };
    const adopt = k => { for (const n of k) if (n && typeof n === "object") n.parent = el; return k; };
    el.setAttribute = (k, v) => { el.attrs[k] = String(v); };
    el.append = (...k) => el.kids.push(...adopt(k));
    el.replaceChildren = (...k) => { el.kids = adopt(k); };
    el.replaceWith = n => { const p = el.parent; p.kids[p.kids.indexOf(el)] = n; n.parent = p; };
    Object.defineProperty(el, "children", { get: () => el.kids });
    el.on = {};
    el.addEventListener = (ev, fn) => { el.on[ev] = fn; };
    el.focus = () => {};
    el.getAttribute = k => el.attrs[k] ?? null;
    el.prepend = (...k) => el.kids.unshift(...adopt(k));
    el.remove = () => { const p = el.parent; if (p) p.kids.splice(p.kids.indexOf(el), 1); };
    return el;
  };
  const ids = {};
  const store = {};
  const window = { bridge, I18N: { tr: (t, v = {}) => t.replace(/\{(\w+)\}/g, (_, k) => v[k]), locale: () => "en" } };
  const sandbox = {
    window, self: window, setTimeout, clearTimeout,
    document: { getElementById: id => (ids[id] ||= node("div")), createElement: node, createElementNS: (_, t) => node(t) },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/git-graph.js"), "utf8"), sandbox);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../renderer/git-graph-panel.js"), "utf8"), sandbox);
  window.GitGraphPanel.connect({ agentCwd: () => agentCwd });
  return { p: window.GitGraphPanel, ids, store };
}

test("panel: opens the agent's project first, draws a row per commit plus the uncommitted row", async () => {
  const calls = [];
  const bridge = {
    gitProjects: async () => ({ saved: [{ path: "C:\\saved", name: "saved", last: 1 }], agents: [{ path: "C:\\agent", name: "agent" }] }),
    gitGraph: async (p, skip) => {
      calls.push([p, skip]);
      return { path: p, status: { branch: "main", files: [{ code: "M", file: "a" }] }, more: true,
        commits: [{ sha: "b".repeat(40), parents: ["a".repeat(40)], author: "A", time: Date.now(), refs: [{ kind: "head", name: "main" }], subject: "two" },
          { sha: "a".repeat(40), parents: [], author: "A", time: Date.now() - 2 * 86400000, refs: [], subject: "one" }] };
    },
  };
  const { p, ids, store } = panel(bridge, "C:\\agent");
  await p.draw();
  assert.deepStrictEqual(calls, [["C:\\agent", 0]]);
  assert.strictEqual(store.ggProject, "C:\\agent");
  assert.strictEqual(ids.ggHead.textContent, "main");
  assert.strictEqual(ids.ggList.kids.length, 3); // uncommitted + 2 commits
  assert.strictEqual(ids.ggList.kids[0].kids[0].className, "gg-row wip");
  assert.strictEqual(ids.tabGitN.textContent, 1);
  assert.strictEqual(ids.ggMore.hidden, false);
  await ids.ggMore.onclick();
  assert.deepStrictEqual(calls.at(-1), ["C:\\agent", 2]); // the next page starts after what's loaded
  assert.strictEqual(ids.ggList.kids.length, 5);
});

test("panel: with no projects it asks you to add one, and a refused folder shows a note", async () => {
  const empty = panel({ gitProjects: async () => ({ saved: [], agents: [] }), gitGraph: async () => assert.fail("no git without a project") });
  await empty.p.draw();
  assert.strictEqual(empty.ids.ggName.textContent, "Choose a project");
  assert.match(empty.ids.ggList.kids[0].textContent, /add one/);
  const refused = panel({ gitProjects: async () => ({ saved: [{ path: "C:\\x", name: "x" }], agents: [] }), gitGraph: async () => ({ error: "not-a-repo" }) });
  await refused.p.draw();
  assert.strictEqual(refused.ids.ggNote.hidden, false);
  assert.match(refused.ids.ggNote.textContent, /git/);
});

test("panel: relative times", () => {
  const { p } = panel({});
  const now = Date.UTC(2026, 11, 10, 12);
  assert.strictEqual(p.ago(now - 30e3, now), "now");
  assert.strictEqual(p.ago(now - 5 * 60e3, now), "{n}m".replace("{n}", 5));
  assert.strictEqual(p.ago(now - 3 * 3600e3, now), "3h");
  assert.strictEqual(p.ago(now - 2 * 86400e3, now), "2d");
});

test("panel: clicking a commit opens its message and files under it, and clicking again closes it", async () => {
  const asked = [];
  const bridge = {
    gitProjects: async () => ({ saved: [{ path: "C:\\p", name: "p" }], agents: [] }),
    gitGraph: async p => ({ path: p, status: { branch: "main", files: [] }, more: false,
      commits: [{ sha: "c".repeat(40), parents: ["d".repeat(40), "e".repeat(40)], author: "A", time: Date.now(), refs: [], subject: "merge" }] }),
    gitCommit: async (p, sha) => { asked.push([p, sha]); return { sha, author: "A", email: "a@x", time: Date.now(), message: "merge\n\nwhy it was merged", parents: ["d", "e"], files: [{ code: "R", file: "b", from: "a" }], more: 4 }; },
    copyText: t => asked.push(["copy", t]),
  };
  const { p, ids } = panel(bridge);
  await p.draw();
  const row = () => ids.ggList.kids[0];
  await row().kids[0].onclick();
  await new Promise(r => setImmediate(r));
  assert.deepStrictEqual(asked[0], ["C:\\p", "c".repeat(40)]);
  assert.strictEqual(row().className, "gg-item open");
  assert.strictEqual(row().kids[1].attrs.class, "gg-rails"); // lanes that go on run beside the details
  assert.strictEqual(row().kids[2].className, "gg-reveal open");
  const box = row().kids[2].kids[0].kids[0];
  const text = JSON.stringify(box, (k, v) => (k === "parent" ? undefined : v));
  assert.match(text, /why it was merged/);
  assert.match(text, /first parent \(5\)/); // 1 listed + 4 more, against the first parent
  assert.match(text, /a → b/);
  box.kids[0].kids[2].onclick(); // Copy SHA
  assert.deepStrictEqual(asked.at(-1), ["copy", "c".repeat(40)]);
  await row().kids[0].onclick();
  assert.strictEqual(row().className, "gg-item");
  assert.strictEqual(asked.filter(a => a[0] !== "copy").length, 1); // details are kept, not asked for again
});

test("panel: Load more shows it is loading, marks where the new page starts, and keeps the graph if it fails", async () => {
  const commit = (n, parent) => ({ sha: n.toString(16).padStart(40, "0"), parents: parent ? [parent.toString(16).padStart(40, "0")] : [], author: "A", time: Date.now() - n * 1000, refs: [], subject: "c" + n });
  let resolve;
  const bridge = {
    gitProjects: async () => ({ saved: [{ path: "C:\\p", name: "p" }], agents: [] }),
    gitGraph: (p, skip) => {
      if (!skip) return Promise.resolve({ path: p, status: { branch: "main", files: [] }, more: true, commits: [commit(1, 2), commit(2, 3)] });
      return new Promise(r => { resolve = () => r({ path: p, status: { branch: "main", files: [] }, more: false, commits: [commit(3, 4), commit(4)] }); });
    },
  };
  const { p, ids } = panel(bridge);
  await p.draw();
  const loading = ids.ggMore.onclick();
  assert.strictEqual(ids.ggMore.className, "gg-more busy");
  assert.strictEqual(ids.ggMore.textContent, "Loading…");
  assert.strictEqual(ids.ggMore.disabled, true);
  resolve(); await loading;
  assert.strictEqual(ids.ggMore.className, "gg-more");
  const rows = ids.ggList.kids;
  assert.strictEqual(rows.length, 5); // 4 commits + "That's the first commit"
  assert.match(rows[2].className, /gg-page/); // the second page starts at the third row
  assert.match(rows[2].className, /gg-new/);
  assert.doesNotMatch(rows[1].className, /gg-new/);
  assert.strictEqual(rows[4].textContent, "That's the first commit");
  assert.strictEqual(ids.ggMore.hidden, true);

  // a failed page keeps what is on screen
  const again = panel({ ...bridge, gitGraph: (pp, skip) => (skip ? Promise.resolve({ error: "x" }) : bridge.gitGraph(pp, 0)) });
  await again.p.draw();
  await again.ids.ggMore.onclick();
  assert.strictEqual(again.ids.ggList.kids.length, 2);
  assert.match(again.ids.ggNote.textContent, /load more/);
  assert.strictEqual(again.ids.ggMore.hidden, false);
});

test("parseDiff numbers old and new lines, skips the headers and the no-newline note, and stops at the limit", () => {
  const text = ["diff --git a/x b/x", "index 1..2 100644", "--- a/x", "+++ b/x", "@@ -3,3 +3,3 @@ function f() {",
    " keep", "-old", "+new", "\\ No newline at end of file", "@@ -20 +20,2 @@", " a\r", "+b", ""].join("\n");
  const d = parseDiff(text);
  assert.strictEqual(d.hunks.length, 2);
  assert.strictEqual(d.hunks[0].head, "@@ -3,3 +3,3 @@ function f() {");
  assert.deepStrictEqual(d.hunks[0].lines, [{ t: " ", a: 3, b: 3, text: "keep" }, { t: "-", a: 4, b: 0, text: "old" }, { t: "+", a: 0, b: 4, text: "new" }]);
  assert.deepStrictEqual(d.hunks[1].lines, [{ t: " ", a: 20, b: 20, text: "a" }, { t: "+", a: 0, b: 21, text: "b" }]);
  assert.strictEqual(d.truncated, false);
  assert.strictEqual(parseDiff(text, 2).truncated, true);
  assert.strictEqual(parseDiff(text, 2).hunks[0].lines.length, 2);
  assert.strictEqual(parseDiff("diff --git a/p b/p\nBinary files a/p and b/p differ\n").binary, true);
  assert.deepStrictEqual(parseDiff(""), { hunks: [], binary: false, truncated: false });
});

test("a diff path must stay inside the project; an untracked file shows as all new lines", () => {
  const root = path.resolve("C:/work/A");
  assert.strictEqual(projects.inside(root, "src/a.js"), true);
  assert.strictEqual(projects.inside(root, "../B/a.js"), false);
  assert.strictEqual(projects.inside(root, path.resolve("C:/Windows/win.ini")), false);
  assert.strictEqual(projects.inside(root, ""), false);
  assert.strictEqual(projects.inside(root, 7), false);
  const read = buf => () => buf;
  const d = projects.untracked(root, "n.txt", read(Buffer.from("one\r\ntwo\n")));
  assert.strictEqual(d.untracked, true);
  assert.deepStrictEqual(d.hunks[0].lines.map(l => [l.t, l.b, l.text]), [["+", 1, "one"], ["+", 2, "two"]]);
  assert.strictEqual(projects.untracked(root, "b.png", read(Buffer.from([137, 80, 0, 1]))).binary, true);
  assert.strictEqual(projects.untracked(root, "gone", () => { throw new Error("ENOENT"); }).missing, true);
  assert.strictEqual(projects.untracked(root, "big", read(Buffer.from("x\n".repeat(600)))).truncated, true);
});

test("panel: clicking a changed file opens its diff under it, and clicking again closes it", async () => {
  const asked = [];
  const bridge = {
    gitProjects: async () => ({ saved: [{ path: "C:\\p", name: "p" }], agents: [] }),
    gitGraph: async p => ({ path: p, status: { branch: "main", files: [{ code: "?", file: "new.txt" }] }, more: false,
      commits: [{ sha: "c".repeat(40), parents: [], author: "A", time: Date.now(), refs: [{ kind: "head", name: "main" }], subject: "one" }] }),
    gitCommit: async (p, sha) => ({ sha, author: "A", email: "a@x", time: Date.now(), message: "one", parents: [], files: [{ code: "R", file: "b.js", from: "a.js" }], more: 0 }),
    gitDiff: async (...a) => { asked.push(a); return a[1] === "WIP" ? { hunks: [], binary: true, truncated: false }
      : { hunks: [{ head: "@@ -1 +1 @@", lines: [{ t: "-", a: 1, b: 0, text: "old" }, { t: "+", a: 0, b: 1, text: "new" }] }], binary: false, truncated: true }; },
  };
  const { p, ids } = panel(bridge);
  await p.draw();
  const text = n => JSON.stringify(n, (k, v) => (k === "parent" ? undefined : v));
  const files = i => ids.ggList.kids[i].kids[2].kids[0].kids[0].kids.find(k => k.className === "gg-files");
  await ids.ggList.kids[1].kids[0].onclick();             // open the commit
  const item = files(1).kids[0], button = item.kids[0];
  assert.strictEqual(button.className, "gg-file");
  assert.strictEqual(button.attrs["aria-expanded"], "false");
  await button.onclick();
  assert.deepStrictEqual(asked[0], ["C:\\p", "c".repeat(40), "b.js", "a.js"]); // a rename asks with both paths
  assert.strictEqual(button.attrs["aria-expanded"], "true");
  const diff = text(item.kids[1]);
  assert.match(diff, /gg-dl del/);
  assert.match(diff, /"textContent":"new"/);
  assert.match(diff, /first 2 lines/);
  await button.onclick();
  assert.strictEqual(button.attrs["aria-expanded"], "false");
  assert.strictEqual(item.kids.length, 1);                 // folded away
  await button.onclick();
  assert.strictEqual(asked.length, 1);                     // the diff is kept, not asked for again
  // the uncommitted row: its files diff against HEAD ("WIP")
  await ids.ggList.kids[0].kids[0].onclick();
  const wip = files(0).kids[0];
  await wip.kids[0].onclick();
  assert.deepStrictEqual(asked.at(-1), ["C:\\p", "WIP", "new.txt", undefined]);
  assert.match(text(wip.kids[1]), /Binary file/);
});

// ---- phase 3: branch filter, search, auto-refresh ----
test("parseBranches lists local branches first, then remote ones, without remote HEAD pointers", () => {
  const b = projects.parseBranches("refs/remotes/origin/HEAD\nrefs/remotes/origin/main\nrefs/heads/main\nrefs/heads/feat/x\r\n");
  assert.deepStrictEqual(b.map(x => [x.ref, x.name, x.kind]), [
    ["refs/heads/main", "main", "branch"], ["refs/heads/feat/x", "feat/x", "branch"], ["refs/remotes/origin/main", "origin/main", "remote"]]);
});

function registered(runOut) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gg-reg-")), repo = fs.mkdtempSync(path.join(os.tmpdir(), "gg-repo-"));
  projects.save(dir, [{ path: repo, name: "r", last: 1 }]);
  const handlers = {};
  projects.register({ app: { getPath: () => dir }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, dialog: {}, runOut: (c, a, o) => runOut(a, o, repo),
    parseStatus: () => ({ branch: "main", files: [] }), known: () => new Set(), saveResult: (w, f) => ({ ok: true, value: f() }) });
  return { handlers, repo, cleanup: () => { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(repo, { recursive: true, force: true }); } };
}

test("gitGraph narrows git log to a listed branch, refuses others, and caps how many it reloads", async () => {
  const logs = [];
  const { handlers, repo, cleanup } = registered(args => {
    assert.strictEqual(args[0], "--no-optional-locks"); // reading must never rewrite .git/index
    const cmd = args[args.indexOf("core.quotepath=false") + 5];
    if (args.includes("for-each-ref")) return "refs/heads/main\nrefs/remotes/origin/main\n";
    if (args.includes("log")) { logs.push(args); return ""; }
    if (args.includes("status")) return "# branch.head main\n";
    return cmd === undefined ? "" : "";
  });
  try {
    const r = await handlers.gitGraph(null, repo, 0, { branch: "refs/remotes/origin/main" });
    assert.strictEqual(r.branch, "refs/remotes/origin/main");
    assert.deepStrictEqual(r.branches.map(b => b.name), ["main", "origin/main"]);
    assert.ok(logs[0].includes("refs/remotes/origin/main") && !logs[0].includes("--all"));
    assert.deepStrictEqual(await handlers.gitGraph(null, repo, 0, { branch: "--output=x" }), { error: "no-branch" });
    await handlers.gitGraph(null, repo, 0, { limit: 999999 });
    assert.ok(logs.at(-1).includes("--all") && logs.at(-1).includes("2001"));
    await handlers.gitGraph(null, repo, 0);
    assert.ok(logs.at(-1).includes("201"));
  } finally { cleanup(); }
});

test("gitWatch tells the page once the .git folder settles, skips lock files, and stops on request", async () => {
  let gitDir;
  const { handlers, repo, cleanup } = registered((args, o, root) => (args.includes("--absolute-git-dir") ? (gitDir = path.join(root, ".git")) + "\n" : ""));
  fs.mkdirSync(path.join(repo, ".git", "refs", "heads"), { recursive: true });
  const sent = [];
  const sender = { isDestroyed: () => false, send: (ch, p) => sent.push([ch, p]), once: () => {} };
  try {
    assert.deepStrictEqual(await handlers.gitWatch({ sender }, "C:\\not-listed"), { ok: false });
    assert.deepStrictEqual(await handlers.gitWatch({ sender }, repo), { ok: true });
    fs.writeFileSync(path.join(gitDir, "index.lock"), "x");
    await new Promise(r => setTimeout(r, 700));
    assert.deepStrictEqual(sent, []);
    fs.writeFileSync(path.join(gitDir, "HEAD"), "ref: refs/heads/main\n");
    fs.writeFileSync(path.join(gitDir, "refs", "heads", "main"), "a".repeat(40));
    await new Promise(r => setTimeout(r, 900));
    assert.deepStrictEqual(sent, [["gitChanged", path.resolve(repo)]]); // several changes, one message
    assert.deepStrictEqual(await handlers.gitWatch({ sender }, null), { ok: true });
    fs.writeFileSync(path.join(gitDir, "HEAD"), "ref: refs/heads/x\n");
    await new Promise(r => setTimeout(r, 700));
    assert.strictEqual(sent.length, 1);
  } finally { await handlers.gitWatch({ sender }, null); cleanup(); }
});

test("panel: search marks matching commits and steps through them; the branch menu and repository changes reload", async () => {
  const calls = [];
  let changed;
  const mk = (n, subject, author = "A") => ({ sha: String(n).repeat(40).slice(0, 40), parents: n > 1 ? [String(n - 1).repeat(40).slice(0, 40)] : [], author, time: Date.now(), refs: n === 3 ? [{ kind: "head", name: "main" }] : [], subject });
  let commits = [mk(3, "fix the menu"), mk(2, "add search", "Bo"), mk(1, "fix typo")];
  const bridge = {
    gitProjects: async () => ({ saved: [{ path: "C:\\p", name: "p" }], agents: [] }),
    gitGraph: async (p, skip, opts) => { calls.push([skip, opts]); return { path: p, status: { branch: "main", files: [] }, more: true, commits, branch: opts?.branch || "",
      branches: [{ ref: "refs/heads/main", name: "main", kind: "branch" }, { ref: "refs/remotes/origin/main", name: "origin/main", kind: "remote" }] }; },
    gitWatch: async p => calls.push(["watch", p]),
    onGitChanged: fn => { changed = fn; },
    gitCommit: async (p, sha) => ({ sha, author: "A", email: "", time: 0, message: "m", parents: [], files: [], more: 0 }),
  };
  const { p, ids } = panel(bridge);
  await p.draw();
  assert.deepStrictEqual(calls.filter(c => c[0] === "watch"), [["watch", "C:\\p"]]);
  assert.strictEqual(ids.ggTools.hidden, false);
  assert.strictEqual(ids.ggBranch.kids.length, 3); // all, Branches, Remote branches
  // search: "fix" matches rows 0 and 2; Enter steps, Escape clears
  const ids2 = ids, keys = ids.ggSearch.on;
  const hits = () => ids2.ggList.kids.map(li => (li.className.includes("gg-hit") ? (li.className.includes("gg-cur") ? "C" : "H") : "-")).join("");
  ids2.ggSearch.value = "fix";
  keys.keydown({ key: "Enter", target: ids2.ggSearch, preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(hits(), "C-H");
  assert.strictEqual(ids2.ggCount.textContent, "1/2");
  assert.match(ids2.ggList.className, /searching/);
  assert.strictEqual(ids2.ggMore.textContent, "Load more to search older commits");
  keys.keydown({ key: "Enter", target: ids2.ggSearch, preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(hits(), "H-C");
  assert.strictEqual(ids2.ggCount.textContent, "2/2");
  ids2.ggSearch.value = "zzz";
  keys.keydown({ key: "Enter", target: ids2.ggSearch, preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(ids2.ggCount.textContent, "No matches");
  let stopped = false;
  keys.keydown({ key: "Escape", target: ids2.ggSearch, preventDefault() {}, stopPropagation() { stopped = true; } });
  assert.ok(stopped); // Esc clears the search without closing the notch
  assert.strictEqual(ids2.ggSearch.value, "");
  assert.doesNotMatch(ids2.ggList.className, /searching/);
  // the branch menu reloads with that branch
  await ids2.ggBranch.onchange({ target: { value: "refs/remotes/origin/main" } });
  assert.strictEqual(JSON.stringify(calls.at(-1)), JSON.stringify([0, { branch: "refs/remotes/origin/main" }]));
  // a change in the repository reloads quietly, as many commits as shown, and keeps the open row
  await ids2.ggList.kids[1].kids[0].onclick();
  commits = [mk(4, "new one"), ...commits];
  changed("c:\\P"); await new Promise(r => setImmediate(r));
  assert.strictEqual(JSON.stringify(calls.at(-1)), JSON.stringify([0, { branch: "refs/remotes/origin/main", limit: 200 }]));
  assert.strictEqual(ids2.ggList.kids.length, 4);
  assert.strictEqual(ids2.ggList.kids[2].className, "gg-item open"); // "add search" is still open, one row lower
  changed("C:\\other"); await new Promise(r => setImmediate(r));
  assert.strictEqual(calls.at(-1)[1].limit, 200);
  assert.strictEqual(calls.filter(c => c[1]?.limit).length, 1); // another project's change is ignored
});
