// iPhone tab (zh-TW fork): runs src/iphone.ps1 while it's turned on, keeps what the iPhone reported (its
// notifications and what it plays) and hands it to the notch. The wire formats are in iphone-protocol.js.
const { StringDecoder } = require("string_decoder");
const p = require("./iphone-protocol");

const KEEP = 30;                      // notifications kept for the tab
const OLD = 15;                       // notifications already on the phone when it connects: only the newest are read
const RETRY = [2000, 5000, 15000, 60000];

// spawn(): starts the helper (a ChildProcess); send(view): to the notch; popup(n): a new notification to show;
// now(): the clock (tests)
function create({ spawn, send, popup, now = Date.now, log = () => {} }) {
  let child = null, enabled = false, tries = 0, timer = null, pushTimer = null;
  let status = "off", name = "", media = null, notes = [];
  let commands = null;                 // what the playing app takes, once the iPhone says; null = not told yet
  let ds = new p.DataSource();
  const pending = new Map();           // uid -> Notification Source event, until its attributes arrive
  const onPhone = new Map();           // every notification the iPhone holds, listed or not: uid -> { category, hasNegative, negative }
  let asked = 0;                       // old notifications asked for since connecting
  let clearedAt = 0;                   // "Clear all": what was on the phone by then stays out of the list

  const view = () => ({ enabled, status, name, media: media && { ...media, position: p.position(media, now()) }, notes, commands });
  // many lines come at once (a connection, a track change): one message per tick is enough
  const push = () => { if (!pushTimer) pushTimer = setTimeout(() => { pushTimer = null; send(view()); }, 50); };
  const write = line => { try { child?.stdin.write(line + "\n"); } catch (e) { log("iphone write", e.message); } };

  function onState(m) {
    status = m.s;
    if (m.name) name = m.name;
    if (m.s === "connected") {
      tries = 0; asked = 0; ds = new p.DataSource(); pending.clear(); onPhone.clear(); // it lists them all again
      write(`ent ${p.WATCH_PLAYER}`); write(`ent ${p.WATCH_TRACK}`);
      for (const q of p.READ_NOW) write(`read ${q}`);
    }
    if (m.s !== "connected") media = media && { ...media, playing: false };
  }

  function onNotificationSource(h) {
    const e = p.parseNotificationSource(h);
    if (!e) return;
    if (e.event === "removed") {
      pending.delete(e.uid); onPhone.delete(e.uid);
      const before = notes.length;
      notes = notes.filter(n => n.uid !== e.uid);
      if (notes.length !== before) push();
      return;
    }
    onPhone.set(e.uid, { category: e.category, hasNegative: e.hasNegative, negative: onPhone.get(e.uid)?.negative || "" });
    if (e.old && ++asked > OLD) return;  // reconnecting with a full notification centre: no flood of requests
    pending.set(e.uid, e);
    write(`ctrl ${p.askAttributes(e.uid)}`);
  }

  function onDataSource(h) {
    for (const a of ds.push(h)) {
      const e = pending.get(a.uid);
      pending.delete(a.uid);
      if (!e) continue;
      if (onPhone.has(a.uid)) onPhone.get(a.uid).negative = a.negative || "";
      const time = p.ancsDate(a.date) || now();
      // cleared here: it comes back neither on reconnecting nor when the iPhone edits it
      if ((e.old || e.event === "modified") && time <= clearedAt) continue;
      const n = {
        uid: a.uid, app: p.appName(a.app), bundle: a.app || "", title: a.title || "", subtitle: a.subtitle || "", body: a.message || "",
        time, category: e.category, positive: e.hasPositive ? a.positive || "" : "", negative: e.hasNegative ? a.negative || "" : "",
      };
      notes = [n, ...notes.filter(x => x.uid !== n.uid)].sort((x, y) => y.time - x.time).slice(0, KEEP);
      push();
      // only new ones pop up; ones already on the phone, silent ones and edits just update the tab
      if (e.event === "added" && !e.old && !e.silent) popup(n);
    }
  }

  function onLine(line) {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.t === "state") onState(m);
    else if (m.t === "ns") return onNotificationSource(m.h);
    else if (m.t === "ds") return onDataSource(m.h);
    else if (m.t === "eu") {
      media = p.applyEntity(media || {}, m.h, now());
      const cut = p.truncated(m.h);
      if (cut) write(`read ${cut}`);
    } else if (m.t === "ea") media = p.applyAttribute(media || {}, m.q, m.h, now());
    else if (m.t === "remote") commands = p.supported(m.h);
    else return;
    push();
  }

  function launch() {
    if (!enabled || child) return;
    clearTimeout(timer);
    status = "searching"; push();
    const c = child = spawn();
    const decoder = new StringDecoder("utf8");
    let buf = "";
    c.stdout.on("data", d => {
      buf += decoder.write(d);
      const parts = buf.split("\n");
      buf = parts.pop();
      for (const l of parts) if (l.trim()) onLine(l.trim());
    });
    c.stderr?.on("data", d => log("iphone", String(d).trim()));
    c.on("error", e => log("iphone", e.message));
    c.on("exit", () => {
      if (child !== c) return;
      child = null;
      if (!enabled) return;
      status = "error"; push();
      timer = setTimeout(launch, RETRY[Math.min(tries++, RETRY.length - 1)]);  // crashed: try again, slower each time
    });
  }

  function stop() {
    enabled = false;
    clearTimeout(timer);
    const c = child;
    child = null;
    if (c) { try { c.stdin.write("quit\n"); } catch {} setTimeout(() => { try { c.kill(); } catch {} }, 1500); }
    status = "off"; media = null; notes = []; commands = null; pending.clear();
    push();
  }

  function setEnabled(on) {
    if (on && !enabled) { enabled = true; tries = 0; launch(); }
    else if (!on && enabled) stop();
  }

  // from the tab: play / pause / next / previous / volume, a notification's action, or clearing the list
  function command(cmd, arg) {
    if (cmd === "clear") {
      // on the iPhone: each one that its negative action clears (the phone then reports them removed)
      if (child && status === "connected") {
        for (const [uid, n] of onPhone) if (p.clearable(n.category, n.hasNegative, n.negative)) write(`ctrl ${p.performAction(uid, true)}`);
      }
      clearedAt = now(); notes = [];
      push();
      return true;
    }
    if (!child || status !== "connected") return false;
    if (cmd === "action") {
      const n = notes.find(x => x.uid === arg?.uid);
      if (!n || !(arg.negative ? n.negative : n.positive)) return false;
      write(`ctrl ${p.performAction(n.uid, !!arg.negative)}`);
      return true;
    }
    if (!Object.hasOwn(p.REMOTE, cmd)) return false;
    write(`remote ${p.REMOTE[cmd]}`);
    return true;
  }

  return { setEnabled, stop, command, view, onLine };
}

module.exports = { create, KEEP, OLD };
