// Builds landing/blog/*.html from the posts below, sharing one head, nav and footer.
// Run: node make-blog.js (from landing/)   (commit the generated .html files)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "blog");
const SITE = "https://islet.loopfound.in";
const esc = s => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const posts = [
  {
    slug: "getting-started",
    date: "2026-12-01",
    title: "Getting started with Islet on Windows",
    desc: "Install Islet, get past SmartScreen, learn the shortcuts and connect Claude Code and Codex in about five minutes.",
    body: `
<p>Islet is a free, open-source notch for Windows 10 (1903 or later) and Windows 11. This guide takes you from download to a working notch, with your AI agents connected.</p>
<h2>1. Download and install</h2>
<p>Get the installer from the <a href="../downloads.html">download page</a>. It installs Islet for everyone on the PC, so Windows asks for admin permission once. It also adds a Start menu entry and a firewall rule that lets Phone drop work on private networks.</p>
<h2>2. If SmartScreen warns you</h2>
<p>The installer isn't code-signed yet, so SmartScreen may say "unknown publisher". The code is on <a href="https://github.com/goprocker/Islet">GitHub</a> for you to check. Choose <strong>More info</strong>, then <strong>Run anyway</strong>. If Smart App Control blocks it, the installer can't run on that PC, but you can run Islet from source instead.</p>
<h2>3. The welcome screen</h2>
<p>On first run, Islet asks about three things: <strong>Start with Windows</strong>, notifications, and the agent hooks for Claude Code and Codex. It changes none of them until you click <strong>Continue</strong>, and you can change each one later from the tray menu or Settings.</p>
<h2>4. Learn four shortcuts</h2>
<ul>
<li><kbd>Alt</kbd>+<kbd>Space</kbd> opens search for apps, files, folders, Wi-Fi, Bluetooth, clipboard and notes.</li>
<li><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd> cycles the notch between pill, open and hidden.</li>
<li><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd> moves Islet to the next monitor.</li>
<li>Right-click the tray icon for the menu and Settings.</li>
</ul>
<h2>5. Connect Claude Code and Codex</h2>
<p>If you accepted the hooks on the welcome screen, you're done: sessions show up in the notch as working, needs you or done. To change it later, use <strong>Tray → Connect to Claude Code and Codex</strong>. Islet backs up your settings file first and only ever removes its own handlers. The hooks run with <code>node</code>, so Node.js needs to be on your PATH. Codex asks you to trust new hooks once.</p>
<h2>6. Make it yours</h2>
<p>Settings cover size, accent colour, animations, notifications, a Do Not Disturb schedule, the pet and more. Changes save as you make them.</p>
<h2>Uninstalling</h2>
<p>Like any Windows app: <strong>Settings → Apps → Islet → Uninstall</strong>. The firewall rule goes with it.</p>
<p>Stuck? <a href="https://github.com/goprocker/Islet/issues/new">Open an issue on GitHub</a>.</p>`,
  },
  {
    slug: "monitor-claude-code-and-codex-on-windows",
    date: "2026-12-01",
    title: "How to watch Claude Code and Codex from your Windows notch",
    desc: "See when an AI coding agent is working, needs you or is done, approve Claude Code requests, and track your plan limits without switching windows.",
    body: `
<p>AI coding agents work in the background, then stop and wait for you, often in a terminal you can't see. Islet shows every Claude Code and Codex session at the top of your screen, so you know when one needs you without switching windows.</p>
<h2>What you see</h2>
<ul>
<li><strong>One column for both agents.</strong> Each session shows <em>working</em>, <em>needs you</em> or <em>done</em>.</li>
<li><strong>The last three actions:</strong> tools it ran, files it edited and its replies.</li>
<li><strong>Allow or Deny</strong> Claude Code permission requests from the notch.</li>
<li><strong>Plan limits as live rings:</strong> your Claude and Codex 5-hour and weekly usage, and when each one resets.</li>
<li><strong>Context:</strong> how full each session's context window is. Click a session to open its folder.</li>
</ul>
<h2>How it works</h2>
<p>Islet adds small hooks to <code>~/.claude/settings.json</code> and, if you use Codex, <code>~/.codex/hooks.json</code>. Each hook sends the event to a server Islet runs on <code>127.0.0.1</code> only, so nothing leaves your PC. Without hooks, Islet guesses the status from the newest Claude Code transcript.</p>
<h2>Setting it up</h2>
<ol>
<li><a href="../downloads.html">Install Islet</a>.</li>
<li>Accept the agent hooks on the welcome screen, or later use <strong>Tray → Connect to Claude Code and Codex</strong>.</li>
<li>Make sure Node.js is on your PATH, because the hooks run with <code>node</code>.</li>
<li>In Codex, approve Islet's hooks once when it asks, or through <code>/hooks</code>.</li>
</ol>
<h2>More for developers</h2>
<p>The Dev panel shows git status for your project and the local dev servers you can open or stop. It also has one-click command snippets and a decoder for copied JSON, JWTs, Base64 and timestamps. The pet codes along while your agent works and asks for you when the agent needs you.</p>
<p>See <a href="../features.html">every feature</a>.</p>`,
  },
  {
    slug: "dynamic-island-for-windows",
    date: "2026-12-01",
    title: "A Dynamic Island for Windows: what it is and how to get one",
    desc: "What a Dynamic-Island-style notch does on a Windows PC, what to look for in one, and how Islet handles music, notifications, battery and your agents.",
    body: `
<p>On a phone, the Dynamic Island keeps live status in one place at the top of the screen. Windows spreads the same information across the taskbar, the system tray, a corner of notification banners and hidden terminal windows. A notch app brings it back into one place.</p>
<h2>What a good Windows notch should do</h2>
<ul>
<li><strong>Stay out of the way.</strong> Clicks should pass through everywhere except the notch, and it should hide behind fullscreen apps.</li>
<li><strong>Be useful at a glance.</strong> Show music, notifications, battery and the things you check every few minutes.</li>
<li><strong>Let you act there.</strong> Skip a song, answer a prompt or open a file without switching windows.</li>
<li><strong>Respect your data.</strong> No account and no tracking.</li>
</ul>
<h2>How Islet does it</h2>
<ul>
<li><strong>Music:</strong> Spotify or any player that uses Windows media controls, with album art, a live wave, timed lyrics, and controls to seek, skip and like.</li>
<li><strong>Notifications:</strong> Windows toasts drop out of the notch with the real app logo, and Do Not Disturb can follow a schedule.</li>
<li><strong>Battery and system:</strong> a black-hole animation when the charger goes in, mic and camera dots, and CPU, memory and disk on demand.</li>
<li><strong>AI agents:</strong> Claude Code and Codex sessions, with Allow and Deny from the notch.</li>
<li><strong>Tools:</strong> search with Alt+Space, clipboard history, notes, a file shelf, Phone drop over a QR code, a world clock, a timer and weather.</li>
</ul>
<h2>Free and open source</h2>
<p>Islet is MIT licensed, with no paid tier. It runs on Windows 10 (1903 or later) and Windows 11. It only goes online to check GitHub for updates and for extras you turn on, such as lyrics, weather and your calendar. See the <a href="../privacy.html">privacy page</a>.</p>
<p><a href="../downloads.html">Get Islet for Windows</a>.</p>`,
  },
];

const head = (title, desc, url, extra = "") => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Islet">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:image" content="${SITE}/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="../favicon-32.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700&family=Figtree:wght@400;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../site.css">
<link rel="stylesheet" href="../chrome.css">
<style>
.post{max-width:68ch;padding-bottom:72px}
.post h2{font-size:1.6rem;margin:40px 0 12px}
.post p,.post li{color:var(--soft);font-size:1.05rem;line-height:1.65}
.post p+p{margin-top:14px}.post ul,.post ol{padding-left:1.2em;display:grid;gap:8px}
.post code,.post kbd{font:.92em ui-monospace,Consolas,monospace;background:#fff;border:1px solid var(--line);border-radius:6px;padding:1px 6px}
.post a{color:var(--ink)}
.meta{color:var(--soft);font-size:15px;margin-top:14px}
.list{list-style:none;padding:0;display:grid;gap:14px;max-width:760px;padding-bottom:72px}
.list a{display:block;background:#fff;border:1px solid var(--line);border-radius:18px;padding:22px;text-decoration:none;color:inherit}
.list a:hover{border-color:var(--ink)}.list h2{font-size:1.35rem}.list p{color:var(--soft);margin-top:6px}
.list time{font-size:14px;color:var(--soft)}
.cta2{display:inline-block;margin-top:36px;background:#000;color:#fff!important;border-radius:999px;padding:12px 22px;text-decoration:none;font-weight:600}
</style>${extra}
</head>
<body>
<header class="top"><div class="sbar">
  <a class="brand" href="../" aria-label="Islet"><img src="../favicon-32.png" alt="" width="22" height="22">Islet</a>
  <nav aria-label="Site"><a href="../features.html">Features</a><a href="../changelog.html">Changelog</a><a href="./" aria-current="page">Blog</a><a href="../about.html">About</a><a class="get" href="../downloads.html">Get Islet</a></nav>
</div></header>
<main class="wrap">`;

const foot = `</main>
<footer class="foot"><div class="sbar">
  <div class="cols">
    <div><a class="brand" href="../"><img src="../favicon-32.png" alt="" width="22" height="22">Islet</a><p>The notch Windows never had. Free and open source, for Windows 10 and 11.</p></div>
    <div><h4>Product</h4><ul><li><a href="../features.html">Features</a></li><li><a href="../downloads.html">Download</a></li><li><a href="../changelog.html">Changelog</a></li><li><a href="./">Blog</a></li></ul></div>
    <div><h4>Project</h4><ul><li><a href="../about.html">About</a></li><li><a href="https://github.com/goprocker/Islet">GitHub</a></li><li><a href="https://github.com/goprocker/Islet/issues/new">Report a problem</a></li></ul></div>
    <div><h4>Legal</h4><ul><li><a href="../privacy.html">Privacy</a></li><li><a href="../terms.html">Terms</a></li><li><a href="https://github.com/goprocker/Islet/blob/main/LICENSE">MIT licence</a></li></ul></div>
  </div>
  <small>© 2026 Gopinath. A product by <a href="https://www.loopfound.in">LoopFound</a>, free and open source under the <a href="https://github.com/goprocker/Islet/blob/main/LICENSE">MIT licence</a>. Islet is not affiliated with Apple or Microsoft.</small>
</div></footer>
</body>
</html>
`;

const nice = d => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

for (const p of posts) {
  const url = `${SITE}/blog/${p.slug}.html`;
  const ld = `\n<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "BlogPosting", headline: p.title, description: p.desc, datePublished: p.date, author: { "@type": "Person", name: "Gopinath R" }, url })}</script>`;
  fs.writeFileSync(path.join(dir, `${p.slug}.html`), head(`${p.title} | Islet`, p.desc, url, ld) +
    `\n  <article class="post"><div class="pagehead"><p class="eyebrow"><a href="./">Blog</a></p><h1>${p.title}</h1><p class="meta">By Gopinath R · <time datetime="${p.date}">${nice(p.date)}</time></p></div>${p.body}\n<a class="cta2" href="../downloads.html">Download Islet, free</a>\n  </article>\n` + foot);
}
const items = posts.map(p => `    <li><a href="${p.slug}.html"><time datetime="${p.date}">${nice(p.date)}</time><h2>${p.title}</h2><p>${p.desc}</p></a></li>`).join("\n");
fs.writeFileSync(path.join(dir, "index.html"), head("Islet blog: guides for the Windows notch", "Guides and notes on Islet, the free Dynamic-Island-style notch for Windows: setup, AI coding agents, and getting more from the top of your screen.", `${SITE}/blog/`) +
  `\n  <div class="pagehead"><p class="eyebrow">Blog</p><h1>Notes from the notch.</h1><p>Guides for getting more out of Islet on Windows.</p></div>\n  <ul class="list">\n${items}\n  </ul>\n` + foot);
console.log(`wrote ${posts.length} posts + index`);
