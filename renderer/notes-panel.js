// Notes panel (zh-TW fork): sticky notes are written on the desktop, each in its own window
// (src/sticky-windows.js, renderer/sticky.*); this panel lists them and brings one forward. New note opens one.
(() => {
  const $ = id => document.getElementById(id);
  const tr = (text, vars) => window.I18N.tr(text, vars);
  let items = [], activeTag = "", dragging = null; // dragging: the id of the note being dragged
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

  const move = async (id, target) => showResult(await window.bridge.stickyMove(id, target));
  const place = id => items.findIndex(n => n.id === id);
  // reorder by dragging a note onto another, or with Alt+left / Alt+right on the focused one
  function wireDrag(li, b, id) {
    const clear = () => li.classList.remove("before", "after");
    b.draggable = true;
    b.ondragstart = e => { dragging = id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", ""); li.classList.add("dragging"); };
    b.ondragend = () => { dragging = null; draw(); }; // also shows what changed during the drag
    li.ondragover = e => {
      if (!dragging || dragging === id) return;
      e.preventDefault();
      li.classList.add(place(dragging) < place(id) ? "after" : "before"); // the side it will land on
    };
    li.ondragleave = e => { if (!li.contains(e.relatedTarget)) clear(); };
    li.ondrop = e => {
      if (!dragging) return;
      e.preventDefault(); clear();
      if (dragging !== id) move(dragging, id);
    };
    b.onkeydown = async e => {
      if (!e.altKey || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const target = (e.key === "ArrowLeft" ? li.previousElementSibling : li.nextElementSibling)?.dataset.id;
      if (target && await move(id, target)) $("stickyList").querySelector(`[data-id="${id}"] .snote`)?.focus();
    };
  }

  // right-click (or the menu key) on a note: delete it, on a second click as in the note's own menu
  const menu = $("stickyMenu"), del = $("stickyDelete");
  let menuFor = null, armed = null;
  function disarm() { clearTimeout(armed); armed = null; del.classList.remove("armed"); del.querySelector("span").textContent = tr("Delete"); }
  function closeMenu(refocus = false) {
    if (menu.hidden) return;
    const id = menuFor;
    menuFor = null; menu.hidden = true; disarm();
    for (const li of $("stickyList").children) li.classList.remove("menu-open");
    if (refocus) $("stickyList").querySelector(`[data-id="${id}"] .snote`)?.focus();
  }
  function openMenu(e, li, id) {
    e.preventDefault();
    closeMenu();
    menuFor = id; menu.hidden = false; disarm();
    li.classList.add("menu-open");
    // at the pointer (from the keyboard: at the note), kept inside the panel
    const p = $("notesPanel").getBoundingClientRect(), at = menu.offsetParent.getBoundingClientRect(), r = li.getBoundingClientRect();
    const x = e.clientX || r.left + 12, y = e.clientY || r.top + 24;
    menu.style.left = `${Math.max(p.left + 4, Math.min(x, p.right - menu.offsetWidth - 4)) - at.left}px`;
    menu.style.top = `${Math.max(p.top + 4, Math.min(y, p.bottom - menu.offsetHeight - 4)) - at.top}px`;
    del.focus({ preventScroll: true });
  }
  del.onclick = async () => {
    if (!armed) {
      del.classList.add("armed"); del.querySelector("span").textContent = tr("Click again to delete");
      armed = setTimeout(disarm, 3000);
      return;
    }
    const id = menuFor;
    closeMenu();
    showResult(await window.bridge.stickyDelete(id));
  };
  menu.oncontextmenu = e => e.preventDefault();
  menu.onkeydown = e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(true); } }; // not the whole notch
  document.addEventListener("pointerdown", e => { if (!menu.contains(e.target)) closeMenu(); });
  $("stickyList").addEventListener("scroll", () => closeMenu());
  window.addEventListener("blur", () => closeMenu());

  function draw() {
    if (menuFor && !items.some(n => n.id === menuFor)) closeMenu(); // deleted meanwhile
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
      li.dataset.id = n.id;
      li.classList.toggle("menu-open", n.id === menuFor);
      li.oncontextmenu = e => openMenu(e, li, n.id);
      wireDrag(li, b, n.id);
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

  window.bridge.onStickies(list => { items = list; if (!dragging) draw(); }); // a redraw would end the drag
  $("stickySearch").oninput = draw;
  $("notesErr").onclick = () => { $("notesErr").hidden = true; };
  $("stickyNew").onclick = async () => showResult(await window.bridge.stickyNew());
  async function open() { closeMenu(); items = await window.bridge.stickiesGet(); draw(); }

  window.NotesPanel = { open, draw };
})();
