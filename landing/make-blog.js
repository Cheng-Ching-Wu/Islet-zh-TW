// The blog posts. Builds landing/blog/*.html through blog-render.js.
// category: Guides | Best apps | AI coding | Explainers; short: the title on the cover art.
// Run: node make-blog.js (from landing/)   (commit the generated .html files)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "./blog-render.js";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "blog");

const posts = [
  {
    slug: "getting-started",
    category: "Guides",
    short: "Getting started",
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
    category: "AI coding",
    short: "Claude Code &amp; Codex in the notch",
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
    category: "Explainers",
    short: "Dynamic Island for Windows",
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
  {
    slug: "best-dynamic-island-apps-for-windows",
    category: "Best apps",
    short: "Best notch apps for Windows",
    pin: true,
    date: "2026-12-01",
    title: "Best Dynamic Island and notch apps for Windows (2026)",
    desc: "Islet, NotchPixel, Notchify, Dynamic Edge, Smart Notch, Isle Notch, the Windhawk mod and more: prices, where to get them and who each one suits.",
    body: `
<p>Windows has no Dynamic Island built in, but more than a dozen apps now add one. They all put a pill at the top of the screen for music and live status. They differ in price, where you install them from, and what else they do.</p>
<p class="note">I make Islet, so read this with that in mind. Facts about other apps come from their Microsoft Store listings, GitHub pages and websites, checked in November 2026. Prices are US prices and change often. Spot something out of date? <a href="https://github.com/goprocker/Islet/issues/new">Tell me on GitHub</a>.</p>
<h2>The short answer</h2>
<ul>
<li><strong>For developers:</strong> Islet. It's free and open source, and built around Claude Code, Codex, CI, git and dev servers.</li>
<li><strong>Free from the Microsoft Store:</strong> Dynamic Edge, Smart Notch or Isle Notch. Each has an optional paid upgrade.</li>
<li><strong>Paid, with lots of extras:</strong> NotchPixel (game stats strip, mic mute key, phone controller) or Notchify (lyrics, widgets).</li>
<li><strong>Already use Windhawk:</strong> its free Dynamic Island mod.</li>
</ul>
<h2>Notch apps for Windows compared</h2>
<div class="tbl"><table>
<thead><tr><th>App</th><th>Price</th><th>Get it from</th><th>Good at</th></tr></thead>
<tbody>
<tr><td><strong>Islet</strong></td><td>Free, MIT</td><td>Website, GitHub</td><td>Claude Code and Codex sessions with Allow/Deny, plan limits, git, dev servers, CI; music, notifications, Phone drop</td></tr>
<tr><td>NotchPixel</td><td>One-time, 7-day trial</td><td>Microsoft Store</td><td>Game FPS strip, one mute key, files to phone, coding agent status, many themes</td></tr>
<tr><td>Notchify</td><td>$3.49, trial</td><td>Microsoft Store</td><td>Notch or island style, synced lyrics, widgets, file tray</td></tr>
<tr><td>Dynamic Edge</td><td>Free, $4.99 Plus</td><td>Microsoft Store</td><td>Top island or a blade on the screen edge</td></tr>
<tr><td>Smart Notch</td><td>Free, $2.99 Pro</td><td>Microsoft Store</td><td>Lyrics, focus timer, camera and mic dots</td></tr>
<tr><td>Isle Notch</td><td>Free, $2.99 Premium</td><td>Microsoft Store</td><td>Per-app volume mixer, Arm builds</td></tr>
<tr><td>Windhawk island mod</td><td>Free, MIT</td><td>Windhawk</td><td>Lyrics, hardware monitor, game overlay</td></tr>
<tr><td>V-Notch</td><td>Free, Apache 2.0</td><td>GitHub</td><td>Lyrics, system stats, a search launcher</td></tr>
<tr><td>DynamicWin, Nusa, WinIsland</td><td>Free</td><td>GitHub</td><td>Media-first islands with a few extras</td></tr>
</tbody></table></div>
<h2>Islet: best for developers</h2>
<p>Islet shows every Claude Code and Codex session as working, needs you or done, with its last three actions. You can Allow or Deny Claude Code requests from the notch and watch your 5-hour and weekly plan limits as rings. A Dev panel shows git status and local dev servers. Music, notifications, battery, search, clipboard, notes and Phone drop are there too.</p>
<p><strong>Keep in mind:</strong> it isn't in the Microsoft Store yet and the installer isn't code-signed, so SmartScreen asks you to confirm. It's about 112 MB because it's built on Electron.</p>
<h2>NotchPixel: the most features, paid</h2>
<p>A one-time purchase after a 7-day trial. It stands out for gamers and streamers: a slim FPS, CPU and GPU strip in fullscreen games, one key to mute the mic everywhere, and a Twitch and YouTube chat drawer. It also shows coding agent status, without Islet's approvals and plan limits.</p>
<h2>Free Microsoft Store options</h2>
<p><strong>Dynamic Edge</strong>, <strong>Smart Notch</strong> and <strong>Isle Notch</strong> are free, install and update through the Store, and sell an optional upgrade. Pick Dynamic Edge to put the island on a side edge, Smart Notch for lyrics and a focus timer, or Isle Notch for a per-app volume mixer.</p>
<h2>Open-source and GitHub options</h2>
<p>Islet, V-Notch and the Windhawk mod publish their source code. DynamicWin and Nusa publish installers on GitHub without the source. With any GitHub download, get it from the project's own page, not a mirror.</p>
<h2>How to choose</h2>
<ol>
<li><strong>Do you use AI coding agents?</strong> Islet is built for that.</li>
<li><strong>Want Store installs and no SmartScreen prompt?</strong> Pick a Microsoft Store app.</li>
<li><strong>Do you game or stream?</strong> NotchPixel has the overlays.</li>
<li><strong>Only want the look?</strong> Any free app will do.</li>
</ol>`,
  },
];

render(posts, dir);
