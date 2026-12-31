// zh-TW fork: the formatted-text editor of a desktop sticky note, after PinNote's (src/lib/noteEditor.ts).
// Bundled by `npm run build:editor` into renderer/vendor/sticky-editor.js, which sticky.html loads as
// window.StickyEditor. Tiptap and esbuild are devDependencies: only the bundle ships.
// Notes stay Markdown text in stickies.json, so search, the notch's Notes panel and older plain notes keep working.
// Only what Markdown can hold is offered; no images (they would need files next to the notes).
// Tables are in sticky-table.js.
const { Editor } = require("@tiptap/core");
const StarterKit = require("@tiptap/starter-kit").default;
const { TaskItem, TaskList } = require("@tiptap/extension-list");
const Highlight = require("@tiptap/extension-highlight").default;
const { Placeholder } = require("@tiptap/extensions");
const { Markdown } = require("@tiptap/markdown");
const tables = require("./sticky-table");
const markdownText = require("../src/markdown-text");

// el: where the editor goes. opts: { markdown, placeholder, linkTitle, gripTitles: { row, col }, onChange(markdown), onLink(href), onFocusChange(focused) }
function create(el, opts) {
  const editor = new Editor({
    element: el,
    content: opts.markdown || "",
    contentType: "markdown",
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        // a plain click never follows a link (it would navigate the note window); Ctrl+click opens it outside
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", HTMLAttributes: { rel: "noopener noreferrer nofollow", title: opts.linkTitle || "" } },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight,
      ...tables.extensions(opts.gripTitles || {}),
      Placeholder.configure({ placeholder: opts.placeholder || "" }),
      // breaks: a single newline is a line break, so notes written as plain text keep their lines
      Markdown.configure({ markedOptions: { gfm: true, breaks: true } }),
    ],
    editorProps: {
      attributes: { class: "note-editor", spellcheck: "false" },
      handleClick(_view, _pos, event) {
        const a = event.target?.closest?.("a");
        if (!a) return false;
        event.preventDefault();
        if (event.ctrlKey || event.metaKey) opts.onLink?.(a.getAttribute("href") || "");
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => opts.onChange?.(ed.getMarkdown()),
    onFocus: () => opts.onFocusChange?.(true),
    onBlur: () => opts.onFocusChange?.(false),
  });
  return {
    editor,
    markdown: () => editor.getMarkdown(),
    // replace the text without it counting as an edit (it came from elsewhere)
    setMarkdown: md => editor.commands.setContent(md || "", { contentType: "markdown", emitUpdate: false }),
    // the stored text had something the editor couldn't show: saving from here would drop it
    lossy: md => markdownText.isLossyLoad(md || "", editor.getText()),
    focusEnd: () => editor.commands.focus("end"),
    setEditable: on => editor.setEditable(on, false),
    isActive: (name, attrs) => editor.isActive(name, attrs),
    // formatting commands for the toolbar, each keeping the focus in the text
    run: cmd => {
      const c = editor.chain().focus();
      if (tables.commands[cmd]) return tables.commands[cmd](c, editor).run();
      ({
        bold: () => c.toggleBold(), italic: () => c.toggleItalic(), underline: () => c.toggleUnderline(),
        strike: () => c.toggleStrike(), highlight: () => c.toggleHighlight(),
        h1: () => c.toggleHeading({ level: 1 }), h2: () => c.toggleHeading({ level: 2 }),
        bullet: () => c.toggleBulletList(), ordered: () => c.toggleOrderedList(), task: () => c.toggleTaskList(),
        code: () => c.toggleCode(), codeBlock: () => c.toggleCodeBlock(), quote: () => c.toggleBlockquote(),
      })[cmd]?.().run();
    },
    onTransaction: fn => editor.on("transaction", fn),
    destroy: () => editor.destroy(),
  };
}

window.StickyEditor = { create, plainText: markdownText.plainText, firstLine: markdownText.firstLine };
