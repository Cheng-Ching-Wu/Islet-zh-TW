// zh-TW fork: sticky notes are stored as Markdown (the desktop note edits it as formatted text, after PinNote).
// This turns it back into plain text for titles, search and the notch's tabs, and tells whether the editor
// dropped any text when it loaded a note (then the note opens read-only instead of losing that text on save).
// Ported from PinNote's src/utils/markdown.ts. Loaded by main (require) and bundled into the note window.

// table rows as their cells' text, without the pipes and the |---| line; other lines unchanged
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const startsTable = (lines, i) => lines[i].includes("|") && !!lines[i + 1]?.includes("|") && DELIMITER.test(lines[i + 1]);
const rowText = line => line.replace(/<br\s*\/?>/gi, " ").replace(/(?<!\\)\|/g, " ").replace(/\s+/g, " ").trim();
function tableText(text) {
  const lines = text.split(/\r?\n/), out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!startsTable(lines, i)) { out.push(lines[i]); continue; }
    out.push(rowText(lines[i++])); // i: now the |---| line, which is left out
    while (lines[i + 1]?.includes("|")) out.push(rowText(lines[++i]));
  }
  return out.join("\n");
}
const hasTable = text => String(text || "").split(/\r?\n/).some((_, i, lines) => startsTable(lines, i));

// Markdown syntax stripped, line structure kept. Light on purpose: it only has to cover what the editor writes.
function plainText(markdown) {
  return tableText(String(markdown || ""))
    .replace(/&nbsp;/g, " ")
    .replace(/^\s*```.*$/gm, "")                          // code fences
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")                   // headings
    .replace(/^\s*(?:>\s?)+/gm, "")                       // quotes
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, "")            // task items
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")            // bullets and numbers
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")               // horizontal rules
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")                 // images carry no text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")              // links: their text
    .replace(/(\*\*|__|~~|==|\+\+)(.+?)\1/g, "$2")        // bold, strike, highlight, underline
    .replace(/(?<![\w*])\*(?!\s)(.+?)\*(?!\w)/g, "$1")    // italic
    .replace(/(?<!\w)_(?!\s)(.+?)_(?!\w)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")                          // inline code
    .replace(/\\([\\`*_{}[\]()#+\-.!=~|>])/g, "$1")       // backslash escapes
    .replace(/[ \t]+$/gm, "");                            // hard-break trailing spaces
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = t => t.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? m;
  const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : m;
});

// letters and digits only: what the text says, whatever its formatting
const fingerprint = t => decode(String(t || "")).normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "");

// true when the editor, given `markdown`, shows less text than the note has
const isLossyLoad = (markdown, loadedText) => fingerprint(plainText(markdown)) !== fingerprint(loadedText);

// the first non-empty line, as plain text
const firstLine = (markdown, max = 80) => (plainText(markdown).split(/\r?\n/).map(l => l.trim()).find(Boolean) || "").slice(0, max);

module.exports = { plainText, hasTable, fingerprint, isLossyLoad, firstLine };
