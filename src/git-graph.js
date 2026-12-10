// Git Graph for the Dev panel (zh-TW fork): parse `git log` and lay the commits out in lanes, like
// VS Code's Git Graph. Pure, so it is tested; the main process runs git (dev-projects.js) and the
// renderer draws the rows (renderer/git-graph-panel.js). Shared like todo-model.js: window.GitGraph
// in the notch, module.exports in Node.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GitGraph = factory();
})(typeof self !== "undefined" ? self : this, function () {
  // one record per commit, fields split by unit separators, so subjects with any character survive
  const FORMAT = "%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s%x1e";

  // `git log --format=FORMAT` -> [{ sha, parents, author, time (ms), refs, subject }]; remotes: see parseRefs
  function parseLog(text, remotes) {
    const out = [];
    for (const rec of String(text || "").split("\x1e")) {
      const f = rec.replace(/^\s+/, "").split("\x1f");
      if (f.length < 6 || !/^[0-9a-f]{7,64}$/.test(f[0])) continue;
      out.push({
        sha: f[0], parents: f[1] ? f[1].split(" ").filter(Boolean) : [], author: f[2],
        time: (Number(f[3]) || 0) * 1000, refs: parseRefs(f[4], remotes), subject: f.slice(5).join("\x1f").trim(),
      });
    }
    return out;
  }

  // `%D` ("HEAD -> main, tag: v1, origin/main, origin/HEAD") -> [{ kind, name }], kind: head | branch |
  // remote | tag. A remote's own HEAD pointer says nothing new and is dropped. remotes: the repo's
  // remote names, so a local branch called "feature/x" isn't mistaken for a remote one.
  function parseRefs(text, remotes = ["origin", "upstream"]) {
    const out = [];
    for (const raw of String(text || "").split(", ")) {
      const r = raw.trim();
      if (!r || r === "HEAD") continue;
      if (r.startsWith("HEAD -> ")) out.push({ kind: "head", name: r.slice(8) });
      else if (r.startsWith("tag: ")) out.push({ kind: "tag", name: r.slice(5) });
      else if (remotes.some(m => r.startsWith(m + "/"))) { if (!r.endsWith("/HEAD")) out.push({ kind: "remote", name: r }); }
      else out.push({ kind: "branch", name: r });
    }
    return out;
  }

  // Lanes: each commit takes the lane that was waiting for it (or the first free one); its first parent
  // keeps that lane (lanes waiting for the same commit meet there) and every other parent branches off
  // into a free lane, or joins a lane that already waits for it. Returns per row { lane, from: [[lane, toLane]] above the dot, to:
  // [[lane, toLane]] below it, through: [lanes passing by] }, plus the widest row.
  // cap > 0 folds every lane from cap on into lane cap (drawn as one grey line): hidden is how many
  // lanes that folded at most.
  function layout(commits, cap = 0) {
    let lanes = [];
    let width = 1, hidden = 0;
    const fold = l => (cap > 0 && l > cap ? cap : l);
    const rows = commits.map(c => {
      let lane = lanes.indexOf(c.sha);
      if (lane < 0) { lane = lanes.indexOf(null); if (lane < 0) { lane = lanes.length; lanes.push(null); } }
      const from = [], through = [], to = [];
      lanes.forEach((s, j) => {
        if (s == null) return;
        if (s === c.sha) from.push([j, lane]); else through.push(j);
      });
      lanes = lanes.map(s => (s === c.sha ? null : s));
      c.parents.forEach((p, k) => {
        // the first parent stays in this lane even when another lane already waits for it: the two
        // lanes meet at that commit, so a branch line stays straight down to where it forked
        if (k === 0 && lanes[lane] == null) { lanes[lane] = p; to.push([lane, lane]); return; }
        const at = lanes.indexOf(p);
        if (at >= 0) { to.push([lane, at]); return; }
        let next = lanes.indexOf(null);
        if (next < 0) { next = lanes.length; lanes.push(null); }
        lanes[next] = p;
        to.push([lane, next]);
      });
      while (lanes.length && lanes[lanes.length - 1] == null) lanes.pop();
      width = Math.max(width, lanes.length, lane + 1);
      if (cap > 0) hidden = Math.max(hidden, lanes.filter((s, j) => s != null && j >= cap).length);
      return {
        lane: fold(lane), folded: cap > 0 && lane >= cap,
        from: from.map(([a, b]) => [fold(a), fold(b)]), to: to.map(([a, b]) => [fold(a), fold(b)]), through: [...new Set(through.map(fold))],
      };
    });
    return { rows, width: cap > 0 ? Math.min(width, cap + 1) : width, hidden };
  }

  // one commit in full: `git show -s --format=DETAIL` -> { sha, author, email, time (ms), message }
  const DETAIL = "%H%x1f%an%x1f%ae%x1f%at%x1f%B";
  function parseDetail(text) {
    const f = String(text || "").split("\x1f");
    if (f.length < 5 || !/^[0-9a-f]{7,64}$/.test(f[0].trim())) return null;
    return { sha: f[0].trim(), author: f[1], email: f[2], time: (Number(f[3]) || 0) * 1000, message: f.slice(4).join("\x1f").replace(/\s+$/, "") };
  }

  // `git diff-tree --name-status` -> [{ code, file, from }]: code is M, A, D, R (renamed, from the old
  // path), C (copied), T (type changed) or U; the similarity score after R and C is dropped
  function parseNameStatus(text) {
    const out = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const [status, a, b] = line.split("\t");
      if (!status || !a || !/^[ACDMRTUX]/.test(status)) continue;
      const code = status[0];
      out.push(b !== undefined && (code === "R" || code === "C") ? { code, file: b, from: a } : { code, file: a });
    }
    return out;
  }

  // one file's patch from `git diff` -> { hunks: [{ head, lines: [{ t, a, b, text }] }], binary, truncated }
  // t is "+" (added), "-" (deleted) or " " (context); a and b are the old and new line numbers (0 = none).
  // Stops after max lines, so a huge file can't flood the panel.
  function parseDiff(text, max = 500) {
    const out = { hunks: [], binary: false, truncated: false };
    let hunk = null, a = 0, b = 0, n = 0;
    for (const raw of String(text || "").split("\n")) {
      const line = raw.replace(/\r$/, "");
      const m = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/);
      if (m) {
        if (n >= max) { out.truncated = true; break; }
        a = +m[1]; b = +m[2];
        hunk = { head: line, lines: [] };
        out.hunks.push(hunk);
        continue;
      }
      if (!hunk) { if (/^Binary files .* differ$/.test(line) || line === "GIT binary patch") out.binary = true; continue; }
      const t = line[0];
      if (t !== "+" && t !== "-" && t !== " ") continue;  // "\ No newline at end of file", the trailing empty line
      if (n >= max) { out.truncated = true; break; }
      hunk.lines.push({ t, a: t === "+" ? 0 : a++, b: t === "-" ? 0 : b++, text: line.slice(1) });
      n++;
    }
    return out;
  }

  return { FORMAT, DETAIL, parseLog, parseRefs, layout, parseDetail, parseNameStatus, parseDiff };
});
