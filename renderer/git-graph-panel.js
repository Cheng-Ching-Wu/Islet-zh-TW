// Dev panel, Git tab (zh-TW fork): pick a local project and see the commit graph of all its branches,
// like VS Code's Git Graph. Read-only. The lanes come from src/git-graph.js (window.GitGraph); git runs
// in the main process (src/dev-projects.js). notch.js calls connect() once and draw() when the tab shows.
// Clicking a row opens its details under it: the whole message and the files it changed; clicking a
// file there opens its diff under it.
(() => {
  const $ = id => document.getElementById(id);
  const tr = (text, vars) => window.I18N.tr(text, vars);
  const locale = () => window.I18N.locale();
  const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const NS = "http://www.w3.org/2000/svg";
  const svgEl = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

  const CAP = 10, LANE = 14, PAD = 9, ROW = 24, MID = ROW / 2;
  const COLORS = ["#0a84ff", "#30d158", "#ff9f0a", "#bf5af2", "#ff375f", "#64d2ff"], GREY = "#636366";
  const KEY = "ggProject";

  let ctx = { agentCwd: () => null };
  let projects = { saved: [], agents: [] };
  let current = "";           // path of the project shown
  let graph = null;           // last gitGraph result, commits of every loaded page
  let busy = false, menuOpen = false, request = 0;
  let openSha = "", copied = "", clicks = 0;
  let reveal = null;          // { sha, wrap, button } of the details on screen, to fold them away
  const details = new Map();  // sha -> gitCommit result, or { loading: true }
  const diffs = new Map();    // sha + "\0" + file -> gitDiff result
  const openFiles = new Set(); // the same keys, for the diffs shown
  let drawn = null;           // { commits, rows, width, now, pages } of the list on screen
  let fresh = null;           // { from, count }: the page "Load more" just added, animated in once
  const reduced = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const remember = p => { current = p || ""; try { if (p) localStorage.setItem(KEY, p); else localStorage.removeItem(KEY); } catch {} };
  const recall = () => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };
  const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const known = p => projects.saved.some(s => same(s.path, p)) || projects.agents.some(s => same(s.path, p));

  function ago(ms, now = Date.now()) {
    const s = Math.max(0, Math.round((now - ms) / 1000));
    if (s < 60) return tr("now");
    if (s < 3600) return tr("{n}m", { n: Math.round(s / 60) });
    if (s < 86400) return tr("{n}h", { n: Math.round(s / 3600) });
    if (s < 86400 * 7) return tr("{n}d", { n: Math.round(s / 86400) });
    return new Date(ms).toLocaleDateString(locale(), { month: "numeric", day: "numeric" });
  }

  // ---- the project button and its menu ----
  function drawHeader() {
    const p = projects.saved.find(s => same(s.path, current)) || projects.agents.find(s => same(s.path, current));
    $("ggName").textContent = p ? p.name : tr("Choose a project");
    $("ggPath").textContent = p ? p.path : tr("Add a local git project to see its branches");
    const head = graph?.status?.branch || "";
    $("ggHead").textContent = head;
    $("ggHead").hidden = !head;
    $("ggProject").setAttribute("aria-expanded", String(menuOpen));
  }

  function pickRow(p, { agent = false } = {}) {
    const li = make("li", { className: "gg-pick-row" });
    const b = make("button", { type: "button", className: "gg-pick" });
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", String(same(p.path, current)));
    b.append(make("span", { className: agent ? "gg-dot" : "gg-folder" }),
      make("span", { className: "gg-pick-text" }, make("b", { textContent: p.name }), make("small", { textContent: agent ? tr("An agent is working here") : p.path })));
    b.onclick = () => { closeMenu(); open(p.path); };
    li.append(b);
    if (!agent) {
      const x = make("button", { type: "button", className: "gg-remove", textContent: "×", title: tr("Remove from the list") });
      x.setAttribute("aria-label", tr("Remove {name} from the list", { name: p.name }));
      x.onclick = () => remove(p.path);
      li.append(x);
    }
    return li;
  }

  function drawMenu() {
    const menu = $("ggMenu");
    menu.hidden = !menuOpen;
    if (!menuOpen) return;
    const agents = projects.agents.filter(a => !projects.saved.some(s => same(s.path, a.path)));
    const kids = [];
    if (agents.length) kids.push(make("li", { className: "gg-sec", textContent: tr("Working now") }), ...agents.map(a => pickRow(a, { agent: true })));
    if (projects.saved.length) kids.push(make("li", { className: "gg-sec", textContent: tr("My projects") }), ...projects.saved.map(p => pickRow(p)));
    const add = make("button", { type: "button", className: "gg-add", textContent: tr("Add a project…") });
    add.onclick = addProject;
    kids.push(make("li", {}, add));
    menu.replaceChildren(...kids);
  }

  function closeMenu() { menuOpen = false; drawMenu(); drawHeader(); }

  async function addProject() {
    closeMenu();
    const r = await window.bridge.gitProjectAdd();
    if (!r.ok) { note(r.error === "not-a-repo" ? tr("That folder isn't inside a git repository.") : tr("Couldn't save the project list: {error}", { error: r.error })); return; }
    projects = r.value;
    if (r.chosen) open(r.chosen); else drawHeader();
  }

  async function remove(p) {
    const r = await window.bridge.gitProjectRemove(p);
    if (!r.ok) { note(tr("Couldn't save the project list: {error}", { error: r.error })); return; }
    projects = r.value;
    if (same(p, current) && !known(p)) { remember(""); graph = null; drawGraph(); }
    drawMenu(); drawHeader();
  }

  function note(text) { $("ggNote").textContent = text; $("ggNote").hidden = !text; }

  // ---- the graph ----
  async function open(p, { more = false } = {}) {
    if (!more) { remember(p); graph = null; openSha = ""; details.clear(); diffs.clear(); openFiles.clear(); }
    const id = ++request;
    busy = true; drawHeader(); drawMore();
    const before = more && graph ? graph.commits.length : 0;
    const r = await window.bridge.gitGraph(p, before);
    if (id !== request) return;
    busy = false;
    fresh = null;
    if (r.error && more && graph) {
      note(tr("Couldn't load more commits. Try again."));  // keep what's already on screen
      drawMore(); return;
    }
    if (r.error) {
      graph = null;
      note(r.error === "not-allowed" ? tr("Add this project again to see it.") : tr("Not a git repository, or git isn't installed."));
    } else {
      note("");
      if (more && graph) { graph = { ...r, commits: [...graph.commits, ...r.commits], pages: [...(graph.pages || []), before] }; fresh = { from: before, count: r.commits.length }; }
      else graph = r;
    }
    drawHeader(); drawGraph();
    if (fresh) revealFresh();
  }

  // the dashed "uncommitted changes" row sits on the checked-out commit's lane
  function withWorkingTree(g) {
    const n = g.status?.files?.length || 0;
    if (!n) return g.commits;
    const head = g.commits.find(c => c.refs.some(r => r.kind === "head"));
    return [{ sha: "WIP", parents: head ? [head.sha] : [], author: "", time: Date.now(), refs: [], subject: tr("Uncommitted changes ({n})", { n }), wip: true }, ...g.commits];
  }

  const x = l => PAD + l * LANE;
  const curve = (a, y1, b, y2) => (a === b ? `M${x(a)} ${y1}V${y2}` : `M${x(a)} ${y1}C${x(a)} ${(y1 + y2) / 2} ${x(b)} ${(y1 + y2) / 2} ${x(b)} ${y2}`);
  const colorOf = l => (l >= CAP ? GREY : COLORS[l % COLORS.length]);

  function rowSvg(row, width, wip) {
    const w = PAD * 2 + (width - 1) * LANE;
    const svg = svgEl("svg", { width: w, height: ROW, viewBox: `0 0 ${w} ${ROW}`, "aria-hidden": "true", class: "gg-lines" });
    svg.style.width = w + "px";
    const paths = new Map(), add = (lane, d, dash) => { const k = dash ? "dash" : colorOf(lane); paths.set(k, (paths.get(k) || "") + d); };
    for (const l of row.through) add(l, curve(l, 0, l, ROW));
    for (const [a, b] of row.from) add(a, curve(a, 0, b, MID), wip);
    for (const [a, b] of row.to) add(b, curve(a, MID, b, ROW), wip);
    for (const [k, d] of paths) svg.append(svgEl("path", k === "dash" ? { d, stroke: "#98989f", "stroke-dasharray": "2 3" } : { d, stroke: k }));
    const c = colorOf(row.lane);
    svg.append(svgEl("circle", wip ? { cx: x(row.lane), cy: MID, r: 4.5, fill: "#000", stroke: "#98989f", "stroke-dasharray": "2 2" }
      : row.head ? { cx: x(row.lane), cy: MID, r: 4.5, fill: "#000", stroke: c } : { cx: x(row.lane), cy: MID, r: 4, fill: c, stroke: c }));
    return svg;
  }

  // the lanes that go on below an opened row, drawn down the side of its details so the graph isn't cut
  function continuing(row, width, wip) {
    return rails(new Set([...row.through, ...row.to.map(([, b]) => b)]), width, wip, "gg-rails");
  }
  function rails(lanes, width, wip, cls) {
    const w = PAD * 2 + (width - 1) * LANE;
    const svg = svgEl("svg", { class: cls, width: w, viewBox: `0 0 ${w} 1`, preserveAspectRatio: "none", "aria-hidden": "true" });
    svg.style.width = w + "px";
    for (const l of lanes) svg.append(svgEl("path", wip ? { d: `M${x(l)} 0V1`, stroke: "#98989f", "stroke-dasharray": "2 3" } : { d: `M${x(l)} 0V1`, stroke: colorOf(l) }));
    return svg;
  }

  function badges(refs) {
    const shown = refs.slice(0, 2).map(r => make("span", { className: `gg-ref ${r.kind}`, textContent: r.name, title: r.name }));
    if (refs.length > 2) shown.push(make("span", { className: "gg-ref more", textContent: `+${refs.length - 2}`, title: refs.slice(2).map(r => r.name).join("\n") }));
    return make("span", { className: "gg-refs" }, ...shown);
  }

  function drawGraph() {
    const list = $("ggList");
    $("tabGitN").textContent = graph?.status?.files?.length || "";
    if (!graph) {
      list.replaceChildren(make("li", { className: "gg-empty", textContent: busy ? tr("Loading…") : current ? "" : tr("Choose a project above, or add one from your computer.") }));
      $("ggFolded").hidden = true; drawMore(); return;
    }
    const commits = withWorkingTree(graph);
    if (!commits.length) { list.replaceChildren(make("li", { className: "gg-empty", textContent: tr("No commits yet") })); $("ggFolded").hidden = true; drawMore(); return; }
    const { rows, width, hidden } = window.GitGraph.layout(commits, CAP);
    const now = Date.now();
    // each page after the first starts with a divider; the rows "Load more" just added slide in
    const offset = commits.length - graph.commits.length;  // the uncommitted row, if any
    const starts = graph.pages || [];
    const pages = new Map(starts.map((from, k) => [offset + from, tr("Commits {from}–{to}", { from: from + 1, to: starts[k + 1] ?? graph.commits.length })]));
    drawn = { commits, rows, width, now, pages };
    list.replaceChildren(...commits.map((c, i) => {
      const li = rowItem(i);
      const k = fresh ? i - (offset + fresh.from) : -1;
      if (k >= 0 && !reduced()) { li.className += " gg-new"; li.style.setProperty?.("--i", Math.min(k, 24)); }
      return li;
    }));
    if (!graph.more && graph.pages?.length) list.append(make("li", { className: "gg-end", textContent: tr("That's the first commit") }));
    $("ggFolded").hidden = !hidden;
    $("ggFolded").textContent = tr("{n} more branches share the grey line on the right", { n: hidden });
    drawMore();
  }

  // one list item: the row (a button that opens the details) and, when open, the details under it
  // animate = this row is opening now: its details grow in from nothing
  function rowItem(i, animate = false) {
    const { commits, rows, width, now } = drawn, c = commits[i];
    const row = { ...rows[i], head: c.refs.some(r => r.kind === "head") };
    const open = openSha === c.sha;
    const b = make("button", { type: "button", className: c.wip ? "gg-row wip" : "gg-row" });
    b.setAttribute("aria-expanded", String(open));
    if (!c.wip) b.title = `${c.sha.slice(0, 7)} · ${c.author} · ${new Date(c.time).toLocaleString(locale())}`;
    b.append(rowSvg(row, width, c.wip), badges(c.refs), make("span", { className: "gg-subj", textContent: c.subject }), make("span", { className: "gg-time", textContent: c.wip ? "" : ago(c.time, now) }));
    b.onclick = () => toggle(i);
    const li = make("li", { className: open ? "gg-item open" : "gg-item" }, b);
    const page = drawn.pages?.get(i);
    if (page) {
      // the divider sits above the row: run the lanes coming down into it past the divider too
      li.className += " gg-page";
      if (li.dataset) li.dataset.page = page;
      li.style.setProperty?.("--gw", PAD * 2 + (width - 1) * LANE + "px");
      li.append(rails(new Set([...row.through, ...row.from.map(([a]) => a)]), width, false, "gg-rails top"));
    }
    if (open) {
      const wrap = grow(detailBox(c, PAD * 2 + (width - 1) * LANE), animate);
      li.append(continuing(row, width, c.wip), wrap);
      reveal = { sha: c.sha, wrap, button: b };
    }
    return li;
  }

  // content in a grid row that goes from 0fr to 1fr, so the height animates to fit; fold() reverses it
  function grow(content, animate) {
    const wrap = make("div", { className: animate ? "gg-reveal" : "gg-reveal open" }, make("div", { className: "gg-reveal-in" }, content));
    if (animate) frame(() => { wrap.className = "gg-reveal open"; });
    return wrap;
  }
  function fold(wrap, done) {
    if (!animated()) { wrap.remove(); done?.(); return; }
    wrap.className = "gg-reveal";
    setTimeout(() => { wrap.remove(); done?.(); }, FOLD_MS);
  }

  function redrawRow(i, animate = false) {
    const li = $("ggList").children?.[i];
    if (li && drawn) li.replaceWith(rowItem(i, animate));
  }

  const animated = () => !reduced() && typeof window.requestAnimationFrame === "function";
  // two frames: the closed state has to be painted once before the open one, or nothing animates
  const frame = fn => (animated() ? window.requestAnimationFrame(() => window.requestAnimationFrame(fn)) : fn());
  const FOLD_MS = 280;

  // fold a row's details away, then draw the row without them
  function collapse(sha) {
    const at = () => drawn.commits.findIndex(k => k.sha === sha);
    if (reveal?.sha === sha && animated()) {
      const { wrap, button } = reveal;
      reveal = null;
      button.setAttribute("aria-expanded", "false");
      wrap.className = "gg-reveal";
      setTimeout(() => { if (openSha !== sha && at() >= 0) redrawRow(at()); }, FOLD_MS);
    } else if (at() >= 0) redrawRow(at());
  }

  async function toggle(i) {
    const c = drawn.commits[i];
    const click = ++clicks;
    if (openSha === c.sha) { openSha = ""; collapse(c.sha); return; }
    // read the commit first, so the details open once at their full height
    if (!c.wip && !details.has(c.sha)) {
      const project = current, button = $("ggList").children?.[i]?.children?.[0];
      button?.setAttribute("aria-busy", "true");
      details.set(c.sha, { loading: true });
      const d = await window.bridge.gitCommit(project, c.sha);
      button?.setAttribute("aria-busy", "false");
      if (project !== current) return;
      details.set(c.sha, d);
      if (click !== clicks) return; // another row was clicked meanwhile
    }
    const before = openSha;
    openSha = c.sha;
    if (before) collapse(before);
    const at = drawn.commits.findIndex(k => k.sha === c.sha);
    if (at >= 0) redrawRow(at, animated());
  }

  const fileTitle = code => ({ M: tr("Modified"), A: tr("Added"), D: tr("Deleted"), R: tr("Renamed"), C: tr("Copied from another file"), T: tr("Type changed"), U: tr("Unmerged"), "?": tr("Untracked") })[code] || code;
  // each file is a button: it opens that file's diff under it
  function fileList(c, files, more) {
    const ul = make("ul", { className: "gg-files" }, ...files.map(f => fileItem(c, f)));
    if (more) ul.append(make("li", { className: "gg-files-more", textContent: tr("{n} more files", { n: more }) }));
    return ul;
  }

  const diffKey = (c, f) => `${c.sha}\0${f.file}`;
  function fileItem(c, f) {
    const name = f.from ? `${f.from} → ${f.file}` : f.file, k = diffKey(c, f);
    const b = make("button", { type: "button", className: "gg-file", title: name },
      make("b", { className: `gg-fc c${f.code === "?" ? "N" : f.code}`, textContent: f.code, title: fileTitle(f.code) }),
      make("span", { textContent: name }));
    b.setAttribute("aria-expanded", String(openFiles.has(k)));
    const li = make("li", { className: "gg-file-item" }, b);
    if (openFiles.has(k) && diffs.has(k)) li.append(grow(diffView(diffs.get(k)), false));
    b.onclick = () => toggleFile(c, f, li, b);
    return li;
  }

  async function toggleFile(c, f, li, b) {
    const k = diffKey(c, f);
    if (openFiles.has(k)) {
      openFiles.delete(k);
      b.setAttribute("aria-expanded", "false");
      const wrap = [...(li.children || [])].find(e => e !== b);
      if (wrap) fold(wrap);
      return;
    }
    if (b.getAttribute("aria-busy") === "true") return;
    if (!diffs.has(k)) {
      const project = current;
      b.setAttribute("aria-busy", "true");
      const d = await window.bridge.gitDiff(project, c.sha, f.file, f.from);
      b.setAttribute("aria-busy", "false");
      if (project !== current) return;
      diffs.set(k, d);
    }
    openFiles.add(k);
    b.setAttribute("aria-expanded", "true");
    li.append(grow(diffView(diffs.get(k)), animated()));
  }

  // the patch: a hunk header, then each line with its old and new line numbers
  function diffView(d) {
    const box = make("div", { className: "gg-diff" });
    const say = text => { box.append(make("p", { className: "gg-diff-note", textContent: text })); return box; };
    if (!d || d.error) return say(tr("Couldn't show the changes in this file."));
    if (d.missing) return say(tr("Couldn't read this file."));
    if (d.binary) return say(tr("Binary file: no text to compare."));
    if (!d.hunks.length) return say(tr("No changes to the text in this file."));
    const rows = [];
    for (const h of d.hunks) {
      rows.push(make("div", { className: "gg-hunk", textContent: h.head }));
      for (const l of h.lines) {
        rows.push(make("div", { className: l.t === "+" ? "gg-dl add" : l.t === "-" ? "gg-dl del" : "gg-dl" },
          make("span", { className: "gg-ln", textContent: l.a || "" }), make("span", { className: "gg-ln", textContent: l.b || "" }),
          make("span", { className: "gg-sg", textContent: l.t === " " ? "" : l.t }), make("span", { className: "gg-dt", textContent: l.text })));
      }
    }
    box.append(make("div", { className: "gg-diff-in" }, ...rows));
    if (d.untracked) box.prepend(make("p", { className: "gg-diff-note", textContent: tr("Not tracked by git yet: the whole file is new.") }));
    if (d.truncated) box.append(make("p", { className: "gg-diff-note", textContent: tr("Showing the first {n} lines.", { n: d.hunks.reduce((n, h) => n + h.lines.length, 0) }) }));
    return box;
  }

  function detailBox(c, indent) {
    const box = make("div", { className: "gg-detail" });
    box.style.marginLeft = indent + "px";
    if (c.wip) {
      const files = graph?.status?.files || [];
      box.append(make("p", { className: "gg-meta", textContent: tr("Not committed yet") }),
        make("p", { className: "gg-files-h", textContent: tr("Changed files ({n})", { n: files.length }) }), fileList(c, files, 0));
      return box;
    }
    const d = details.get(c.sha);
    if (!d || d.loading) { box.append(make("p", { className: "gg-meta", textContent: tr("Loading…") })); return box; }
    if (d.error) { box.append(make("p", { className: "gg-meta", textContent: tr("Couldn't read this commit.") })); return box; }
    const copy = make("button", { type: "button", className: "gg-copy", textContent: copied === d.sha ? tr("Copied") : tr("Copy SHA") });
    copy.onclick = () => { window.bridge.copyText(d.sha); copied = d.sha; copy.textContent = tr("Copied"); };
    const when = new Date(d.time).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
    box.append(make("div", { className: "gg-meta" }, make("code", { textContent: d.sha.slice(0, 10), title: d.sha }), make("span", { textContent: `${d.author} · ${when}`, title: d.email }), copy),
      make("p", { className: "gg-msg", textContent: d.message }));
    const n = d.files.length + d.more;
    box.append(make("p", { className: "gg-files-h", textContent: d.parents.length > 1 ? tr("Changed files compared with the first parent ({n})", { n }) : tr("Changed files ({n})", { n }) }));
    if (n) box.append(fileList(c, d.files, d.more));
    return box;
  }

  // bring the first new row up near the top, so it's clear more commits arrived below
  function revealFresh() {
    const list = $("ggList"), first = drawn && list.children?.[drawn.commits.length - graph.commits.length + fresh.from];
    if (!first?.getBoundingClientRect) return;
    const top = list.scrollTop + first.getBoundingClientRect().top - list.getBoundingClientRect().top - 4;
    list.scrollTo({ top, behavior: reduced() ? "auto" : "smooth" });
  }

  function drawMore() {
    const b = $("ggMore");
    b.hidden = !graph?.more;
    b.disabled = busy;
    b.className = busy ? "gg-more busy" : "gg-more";
    b.setAttribute("aria-busy", String(busy));
    b.textContent = busy && graph ? tr("Loading…") : tr("Load more");
  }

  // ---- entry points ----
  async function draw() {
    projects = await window.bridge.gitProjects();
    const agent = ctx.agentCwd();
    const pick = [recall(), agent, projects.saved[0]?.path].find(p => p && known(p)) || "";
    drawMenu();
    if (pick) await open(pick); else { remember(""); graph = null; drawHeader(); drawGraph(); }
  }

  function connect(c) {
    ctx = { ...ctx, ...c };
    $("ggProject").onclick = async () => {
      menuOpen = !menuOpen;
      if (menuOpen) projects = await window.bridge.gitProjects();
      drawMenu(); drawHeader();
    };
    $("ggRefresh").onclick = () => (current ? open(current) : draw());
    $("ggMore").onclick = () => current && open(current, { more: true });
    $("ggMenu").addEventListener("keydown", e => { if (e.key === "Escape") { closeMenu(); $("ggProject").focus(); } });
  }

  window.GitGraphPanel = { connect, draw, ago };
})();
