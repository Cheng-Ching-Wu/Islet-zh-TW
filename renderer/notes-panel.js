// Notes panel (zh-TW fork): sticky notes are written on the desktop, each in its own window
// (src/sticky-windows.js, renderer/sticky.*); this panel lists them and brings one forward. New note opens one.
(() => {
  const $ = id => document.getElementById(id);
  const tr = (text, vars) => window.I18N.tr(text, vars);
  let items = [], activeTag = "";
  // the title-bar colours of a note on the desktop (renderer/sticky.css, after PinNote)
  const COLORS = { yellow: "#fcec8f", blue: "#c2dcf7", green: "#c3eabb", pink: "#f8c8dc", purple: "#dccdf7", gray: "#dededb" };
  const showResult = r => { $("notesErr").hidden = r.ok; if (!r.ok) $("notesErr").textContent = tr("Not saved ({error})", { error: r.error }); return r.ok; };
  // notes are Markdown: a note is called by its title, else its first line without its # / - [ ] / ** markers
  const plainLine = l => l.replace(/^\s*(?:#{1,6}\s+|(?:>\s?)+|[-*+]\s+\[[ xX]\]\s+|(?:[-*+]|\d+[.)])\s+)/, "").replace(/(\*\*|__|~~|==|\+\+|`)(.+?)\1/g, "$2").replace(/\\(.)/g, "$1").trim();
  // a table's row is called by its cells; its |---| line has no text
  const rowLine = l => /^\s*\|/.test(l) ? l.replace(/<br\s*\/?>/gi, " ").replace(/(?<!\\)\|/g, " ").replace(/^[\s:-]+$/, "").replace(/\s+/g, " ").trim() : l;
  const firstLine = text => String(text || "").split(/\r?\n/).map(l => plainLine(rowLine(l))).find(l => l && !/^(```|(?:[-*_]\s*){3,}$)/.test(l)) || "";
  const title = s => (s.title?.trim() || firstLine(s.text) || tr("Empty note")).slice(0, 60);
  const make = (tag, props) => Object.assign(document.createElement(tag), props);

  function draw() {
    const { normalizeTags, tagKey, parseQuery, matches } = window.NoteTags;
    const query = parseQuery($("stickySearch").value);
    const filters = $("stickyTagFilters");
    const tags = normalizeTags(items.flatMap(note => note.tags || [])).sort((a, b) => a.localeCompare(b, window.I18N.locale()));
    if (activeTag && !tags.some(tag => tagKey(tag) === activeTag)) activeTag = "";
    const chooseTag = tag => {
      activeTag = tag;
      draw();
      [...filters.children].find(b => b.dataset.tag === tag)?.focus();
    };
    filters.hidden = !tags.length;
    filters.replaceChildren(...["", ...tags].map(tag => {
      const key = tagKey(tag);
      const chip = make("button", { type: "button", textContent: tag ? `#${tag}` : tr("All tags") });
      chip.dataset.tag = key;
      chip.setAttribute("aria-pressed", key === activeTag);
      chip.onclick = () => chooseTag(key);
      return chip;
    }));
    const rows = items.filter(note => matches(note, query, activeTag)).map(n => {
      const li = make("li"), b = make("button");
      b.className = "snote" + (n.onDesktop ? "" : " off");
      b.title = n.onDesktop ? tr("Bring to front") : tr("Put back on the desktop");
      b.append(make("i", { style: `background:${COLORS[n.color] || COLORS.yellow}` }),
        make("span", { textContent: title(n) }),
        make("small", { textContent: n.onDesktop ? tr("on desktop") : tr("put away") }));
      b.onclick = async () => showResult(await window.bridge.stickyShow(n.id));
      li.append(b);
      if (n.tags?.length) {
        const tagLine = make("small", { className: "snote-tags", textContent: n.tags.map(tag => `#${tag}`).join(" · ") });
        tagLine.title = tagLine.textContent;
        li.append(tagLine);
      }
      return li;
    });
    if (!rows.length) rows.push(make("li", { className: "tempty", textContent: items.length ? tr("No notes match the search.") : tr("No notes yet. Click New note to start one.") }));
    $("stickyList").replaceChildren(...rows);
  }

  window.bridge.onStickies(list => { items = list; draw(); });
  $("stickySearch").oninput = draw;
  $("notesErr").onclick = () => { $("notesErr").hidden = true; };
  $("stickyNew").onclick = async () => showResult(await window.bridge.stickyNew());
  async function open() { items = await window.bridge.stickiesGet(); draw(); }

  window.NotesPanel = { open, draw };
})();
