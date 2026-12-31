// zh-TW fork: tables for the desktop sticky note's editor (scripts/sticky-editor.entry.js), kept to what a
// Markdown table can hold, so a note looks the same after it is saved and opened again.
const { Extension } = require("@tiptap/core");
const { Table, TableRow, TableHeader, TableCell } = require("@tiptap/extension-table");
const { Plugin, TextSelection } = require("@tiptap/pm/state");
const { Fragment } = require("@tiptap/pm/model");
const { TableMap } = require("@tiptap/pm/tables");
const { hasTable } = require("../src/markdown-text");

// lines of text only (saved as <br>): Markdown cells hold no lists, headings or code blocks
const content = "paragraph+";

// a table as Markdown stores it: the first row is the header, the others are not, and no cell spans others.
// Returns the changes to make, or null when there is nothing to change.
function tidy(table, nodes) {
  const map = TableMap.get(table);
  if (map.problems) return null; // rows of different lengths: prosemirror-tables evens them out first
  const typeOf = row => row ? nodes.tableCell : nodes.tableHeader;
  let spans = false;
  const retype = [];
  table.forEach((row, rowPos, r) => row.forEach((cell, cellPos) => {
    if (cell.attrs.colspan > 1 || cell.attrs.rowspan > 1) spans = true;
    if (cell.type !== typeOf(r)) retype.push({ pos: rowPos + 1 + cellPos, type: typeOf(r), attrs: cell.attrs });
  }));
  if (!spans) return retype.length ? { retype } : null;
  // the text of a merged cell stays in its first place; the other places it covered become empty cells
  const seen = new Set(), rows = [];
  for (let r = 0; r < map.height; r++) {
    const cells = [];
    for (let c = 0; c < map.width; c++) {
      const pos = map.map[r * map.width + c];
      const cell = seen.has(pos) ? null : table.nodeAt(pos);
      seen.add(pos);
      cells.push(cell ? typeOf(r).create({ ...cell.attrs, colspan: 1, rowspan: 1, colwidth: null }, cell.content) : typeOf(r).createAndFill());
    }
    rows.push(nodes.tableRow.create(null, cells));
  }
  return { table: table.type.create(table.attrs, rows) };
}

// list with the item at `from` moved to `to`
const moved = (list, from, to) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; };
const childrenOf = node => Array.from({ length: node.childCount }, (_, i) => node.child(i));

// moves a row or column ("row" / "col") of the table at `pos`; the caret stays in the cell it was in.
// The header row stays first. Returns the transaction, or null when there is nothing to move.
function moveLine(state, pos, axis, from, to) {
  const table = state.doc.nodeAt(pos);
  if (table?.type.name !== "table") return null;
  const map = TableMap.get(table), count = axis === "row" ? map.height : map.width, first = axis === "row" ? 1 : 0;
  if (map.problems || from === to || Math.min(from, to) < first || Math.max(from, to) >= count) return null;
  const rows = childrenOf(table);
  if (rows.some(row => row.childCount !== map.width)) return null; // merged cells
  const next = axis === "row" ? moved(rows, from, to) : rows.map(row => row.copy(Fragment.from(moved(childrenOf(row), from, to))));
  const tr = state.tr, caret = state.selection.$head;
  let keep = null; // the caret's row, column and place in its cell
  for (let d = caret.depth; d > 1; d--) {
    if (caret.node(d - 1).type.name === "tableRow" && caret.before(d - 2) === pos) keep = { row: caret.index(d - 2), col: caret.index(d - 1), offset: caret.pos - caret.before(d) };
  }
  const created = table.copy(Fragment.from(next));
  tr.replaceWith(pos, pos + table.nodeSize, created);
  if (keep) {
    const order = moved([...Array(count).keys()], from, to);
    keep[axis] = order.indexOf(keep[axis]);
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1 + TableMap.get(created).positionAt(keep.row, keep.col, created) + keep.offset)));
  }
  return tr;
}

// Alt+arrows: the row or column with the caret, one place along
function moveCaretLine(editor, axis, by) {
  const { $head } = editor.state.selection;
  for (let d = $head.depth; d > 0; d--) {
    if ($head.node(d).type.name !== "table") continue;
    const from = axis === "row" ? $head.index(d) : $head.index(d + 1);
    const tr = moveLine(editor.state, $head.before(d), axis, from, from + by);
    if (tr) editor.view.dispatch(tr.scrollIntoView());
    return true; // in a table the keys do nothing else, even at its edge
  }
  return false;
}

// the grips: a bar left of the row and one above the column under the pointer; drag one to move it.
// They sit next to the text (not in it), in the element that scrolls it.
function gripView(view, titles) {
  const host = view.dom.parentElement;
  const make = className => Object.assign(document.createElement("div"), { className, hidden: true });
  const grips = { row: make("table-grip row"), col: make("table-grip col") }, line = make("table-drop");
  grips.row.title = titles.row || ""; grips.col.title = titles.col || "";
  host.append(grips.row, grips.col, line);
  let at = null, drag = null; // at: { table (element), row, col } under the pointer
  const place = (el, box) => {
    const h = host.getBoundingClientRect();
    el.style.left = `${box.left - h.left + host.scrollLeft}px`; el.style.top = `${box.top - h.top + host.scrollTop}px`;
    el.style.width = `${box.width}px`; el.style.height = `${box.height}px`;
    el.hidden = false;
  };
  const hide = () => { at = null; grips.row.hidden = grips.col.hidden = line.hidden = true; };
  const boxes = (table, axis) => [...(axis === "row" ? table.rows : table.rows[0].cells)].map(e => e.getBoundingClientRect());
  function show(cell) {
    const table = cell.closest("table"), row = cell.parentElement.rowIndex, col = cell.cellIndex;
    at = { table, row, col };
    const area = table.parentElement.getBoundingClientRect(), r = cell.parentElement.getBoundingClientRect(), c = table.rows[0].cells[col].getBoundingClientRect();
    if (row > 0 && table.rows.length > 2) place(grips.row, { left: area.left - 9, top: r.top + 1, width: 7, height: r.height - 2 }); else grips.row.hidden = true;
    const left = Math.max(c.left, area.left), right = Math.min(c.right, area.right); // the part not scrolled away
    if (table.rows[0].cells.length > 1 && right - left > 8) place(grips.col, { left: left + 1, top: area.top - 9, width: right - left - 2, height: 7 }); else grips.col.hidden = true;
  }
  function hover(event) {
    if (drag || event.target.classList?.contains("table-grip")) return;
    const cell = view.editable && view.dom.contains(event.target) ? event.target.closest("th, td") : null;
    if (cell) return show(cell);
    const area = at?.table.isConnected && at.table.parentElement.getBoundingClientRect();
    // on the way from a cell to its grip
    if (!area || event.clientX < area.left - 14 || event.clientX > area.right || event.clientY < area.top - 14 || event.clientY > area.bottom) hide();
  }
  function track(event) {
    const { axis, table, from } = drag, isRow = axis === "row";
    const h = host.getBoundingClientRect(), wrap = table.parentElement, w = wrap.getBoundingClientRect();
    if (isRow) host.scrollTop += event.clientY < h.top + 16 ? -8 : event.clientY > h.bottom - 16 ? 8 : 0;
    else wrap.scrollLeft += event.clientX < w.left + 16 ? -8 : event.clientX > w.right - 16 ? 8 : 0;
    const list = boxes(table, axis), pointer = isRow ? event.clientY : event.clientX;
    let gap = list.filter(b => pointer > (isRow ? b.top + b.height / 2 : b.left + b.width / 2)).length;
    if (isRow) gap = Math.max(gap, 1); // below the header row
    drag.to = gap > from ? gap - 1 : gap;
    line.hidden = drag.to === from;
    if (line.hidden) return;
    const edge = gap < list.length ? list[gap] : list[gap - 1], end = gap === list.length, area = wrap.getBoundingClientRect();
    if (isRow) place(line, { left: area.left, top: (end ? edge.bottom : edge.top) - 1, width: Math.min(area.width, table.offsetWidth), height: 2 });
    else place(line, { left: Math.min(Math.max(end ? edge.right : edge.left, area.left + 1), area.right - 1) - 1, top: area.top, width: 2, height: table.offsetHeight });
  }
  function finish(drop) {
    if (!drag) return;
    const { grip, axis, pos, from, to, doc } = drag;
    drag = null;
    grip.classList.remove("dragging");
    hide();
    // a note changed meanwhile (synced from another PC) is left as it is
    const tr = drop && doc === view.state.doc && moveLine(view.state, pos, axis, from, to);
    if (tr) view.dispatch(tr);
  }
  for (const [axis, grip] of Object.entries(grips)) {
    grip.addEventListener("mousedown", event => event.preventDefault()); // the caret stays where it is
    grip.addEventListener("pointerdown", event => {
      if (event.button !== 0 || !at?.table.isConnected) return;
      const $cell = view.state.doc.resolve(view.posAtDOM(at.table.rows[0].cells[0], 0));
      let depth = $cell.depth;
      while (depth && $cell.node(depth).type.name !== "table") depth--;
      if (!depth) return;
      drag = { grip, axis, table: at.table, pos: $cell.before(depth), from: at[axis], to: at[axis], doc: view.state.doc };
      grip.setPointerCapture(event.pointerId);
      grip.classList.add("dragging");
    });
    grip.addEventListener("pointermove", event => { if (drag) track(event); });
    grip.addEventListener("pointerup", () => finish(true));
    grip.addEventListener("pointercancel", () => finish(false));
    grip.addEventListener("lostpointercapture", () => finish(false));
  }
  const escape = event => { if (drag && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(false); } };
  const leave = () => { if (!drag) hide(); };
  host.addEventListener("pointermove", hover);
  host.addEventListener("pointerleave", leave);
  document.addEventListener("keydown", escape, true);
  return {
    update(_view, before) { if (before.doc !== view.state.doc) { if (drag) finish(false); else hide(); } },
    destroy() {
      host.removeEventListener("pointermove", hover); host.removeEventListener("pointerleave", leave);
      document.removeEventListener("keydown", escape, true);
      for (const el of [grips.row, grips.col, line]) el.remove();
    },
  };
}

// lists, headings and the like in a copied table's cells become lines, or they would end up outside the table
function flattenCells(html) {
  if (!/<table[\s>]/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const el of [...doc.querySelectorAll(":is(td, th) :is(ul, ol, li, blockquote, pre, h1, h2, h3, h4, h5, h6)")].reverse()) {
    if (/^(UL|OL|BLOCKQUOTE)$/.test(el.tagName) || el.querySelector("p, div")) { el.replaceWith(...el.childNodes); continue; }
    const p = doc.createElement("p");
    p.append(...el.childNodes);
    el.replaceWith(p);
  }
  return doc.body.innerHTML;
}

const MarkdownTables = Extension.create({
  name: "markdownTables",
  addOptions: () => ({ titles: {} }), // the grips' tooltips: { row, col }
  addKeyboardShortcuts() {
    const move = (axis, by) => () => moveCaretLine(this.editor, axis, by);
    return { "Alt-ArrowUp": move("row", -1), "Alt-ArrowDown": move("row", 1), "Alt-ArrowLeft": move("col", -1), "Alt-ArrowRight": move("col", 1) };
  },
  addProseMirrorPlugins() {
    const { editor, options } = this;
    return [new Plugin({
      view: view => gripView(view, options.titles),
      appendTransaction(transactions, _old, state) {
        if (!transactions.some(t => t.docChanged)) return null;
        const tr = state.tr, found = [];
        state.doc.descendants((node, pos) => {
          if (node.type.name === "table") { found.push([node, pos]); return false; }
          return !node.isTextblock;
        });
        for (const [node, pos] of found.reverse()) { // last first: earlier positions stay valid
          const change = tidy(node, state.schema.nodes);
          if (change?.table) tr.replaceWith(pos, pos + node.nodeSize, change.table);
          for (const c of change?.retype || []) tr.setNodeMarkup(pos + 1 + c.pos, c.type, c.attrs);
        }
        return tr.docChanged ? tr : null;
      },
      props: {
        transformPastedHTML: flattenCells,
        // a Markdown table pasted as text becomes a table; a copied real table (HTML) is handled by the editor itself
        handlePaste(_view, event) {
          const data = event.clipboardData, text = data?.getData("text/plain") || "";
          if (!hasTable(text) || /<table[\s>]/i.test(data.getData("text/html"))) return false;
          if (editor.isActive("table") || editor.isActive("codeBlock")) return false;
          return editor.commands.insertContent(text, { contentType: "markdown" });
        },
      },
    })];
  },
});

// without the blank lines the package puts around a table: with two tables they would grow on every save
const MarkdownTable = Table.extend({ renderMarkdown: (node, h) => Table.config.renderMarkdown(node, h).trim() });
const extensions = titles => [MarkdownTable, TableRow, TableHeader.extend({ content }), TableCell.extend({ content }), MarkdownTables.configure({ titles })];

// the last row or column takes the table with it
const commands = {
  table: c => c.insertTable({ rows: 3, cols: 2, withHeaderRow: true }),
  rowAdd: c => c.addRowAfter(),
  colAdd: c => c.addColumnAfter(),
  rowDelete: (c, editor) => editor.can().deleteRow() ? c.deleteRow() : c.deleteTable(),
  colDelete: (c, editor) => editor.can().deleteColumn() ? c.deleteColumn() : c.deleteTable(),
  tableDelete: c => c.deleteTable(),
};

module.exports = { extensions, commands, tidy, moveLine };
