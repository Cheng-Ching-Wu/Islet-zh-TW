// iPhone over Bluetooth LE (zh-TW fork): Apple's ANCS (notifications) and AMS (now playing) wire formats.
// src/iphone.ps1 only moves bytes (hex) between the iPhone and this file, so everything here is testable.
// Specs: Apple "ANCS Specification" and "Apple Media Service" (Bluetooth accessory design guidelines).

const hex = b => Buffer.from(b).toString("hex");
const bytes = h => (typeof h === "string" && /^([0-9a-f]{2})*$/i.test(h) ? Buffer.from(h, "hex") : Buffer.alloc(0));

// ---- ANCS ----
const CATEGORIES = ["other", "incomingCall", "missedCall", "voicemail", "social", "schedule", "email", "news", "health", "business", "location", "entertainment"];
const EVENTS = ["added", "modified", "removed"];
// notification attributes asked for, with the most bytes wanted for the text ones
const ATTR = { app: 0, title: 1, subtitle: 2, message: 3, date: 5, positive: 6, negative: 7 };
const ASK = [[ATTR.app], [ATTR.title, 64], [ATTR.subtitle, 64], [ATTR.message, 300], [ATTR.date], [ATTR.positive], [ATTR.negative]];

// Notification Source: 8 bytes per event
function parseNotificationSource(h) {
  const b = bytes(h);
  if (b.length < 8) return null;
  return {
    event: EVENTS[b[0]] || "unknown", category: CATEGORIES[b[2]] || "other", count: b[3], uid: b.readUInt32LE(4),
    silent: !!(b[1] & 1), important: !!(b[1] & 2), old: !!(b[1] & 4), hasPositive: !!(b[1] & 8), hasNegative: !!(b[1] & 16),
  };
}

// Control Point: GetNotificationAttributes(uid, ASK)
function askAttributes(uid) {
  const out = [0, uid & 255, (uid >>> 8) & 255, (uid >>> 16) & 255, (uid >>> 24) & 255];
  for (const [id, max] of ASK) { out.push(id); if (max) out.push(max & 255, max >> 8); }
  return hex(out);
}
// Control Point: PerformNotificationAction(uid, 0 positive | 1 negative)
// "Clear all" on the iPhone too: ANCS can only press a notification's negative action, which clears most of them
// but declines a call, and could delete or archive in some apps. Those are left alone.
const UNSAFE = /decline|reject|delete|trash|archive|block|report|spam|拒|刪|删|垃圾|封存|封鎖|檢舉|举报/i;
const clearable = (category, hasNegative, label = "") => !!hasNegative && category !== "incomingCall" && !UNSAFE.test(label);
const performAction = (uid, negative) => hex([2, uid & 255, (uid >>> 8) & 255, (uid >>> 16) & 255, (uid >>> 24) & 255, negative ? 1 : 0]);

// Data Source answers can arrive in pieces (one GATT notification holds ~20-180 bytes): keep bytes until a whole
// answer to GetNotificationAttributes is there. Answers come one at a time, in the order they were asked.
class DataSource {
  constructor() { this.buf = Buffer.alloc(0); }
  push(h) {
    this.buf = Buffer.concat([this.buf, bytes(h)]);
    const out = [];
    for (;;) {
      const r = this.take();
      if (r === undefined) break;
      if (r) out.push(r);
    }
    return out;
  }
  // one answer off the front: an object, null for junk that was dropped, undefined when more bytes are needed
  take() {
    const b = this.buf;
    if (!b.length) return undefined;
    if (b[0] !== 0) { this.buf = Buffer.alloc(0); return null; } // not an attributes answer: start over
    if (b.length < 5) return undefined;
    const n = { uid: b.readUInt32LE(1) };
    let i = 5;
    for (let k = 0; k < ASK.length; k++) {
      if (i + 3 > b.length) return undefined;
      const id = b[i], len = b.readUInt16LE(i + 1);
      if (i + 3 + len > b.length) return undefined;
      const v = b.subarray(i + 3, i + 3 + len).toString("utf8");
      const name = Object.keys(ATTR).find(key => ATTR[key] === id);
      if (name) n[name] = v;
      i += 3 + len;
    }
    this.buf = b.subarray(i);
    return n;
  }
}

// "20261210T155000" -> ms (the phone's local time)
function ancsDate(s) {
  const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/.exec(s || "");
  return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0;
}

// bundle ids of common apps -> names; anything else shows the last part of its id
const APPS = {
  "com.apple.MobileSMS": "Messages", "com.apple.mobilephone": "Phone", "com.apple.facetime": "FaceTime", "com.apple.mobilemail": "Mail",
  "com.apple.reminders": "Reminders", "com.apple.mobilecal": "Calendar", "com.apple.mobiletimer": "Clock", "com.apple.Health": "Health",
  "com.apple.Passbook": "Wallet", "com.apple.news": "News", "com.apple.findmy": "Find My", "com.apple.Home": "Home", "com.apple.shortcuts": "Shortcuts",
  "jp.naver.line": "LINE", "net.whatsapp.WhatsApp": "WhatsApp", "com.facebook.Messenger": "Messenger", "com.facebook.Facebook": "Facebook",
  "com.burbn.instagram": "Instagram", "ph.telegra.Telegraph": "Telegram", "com.hammerandchisel.discord": "Discord", "com.tinyspeck.chatlyio": "Slack",
  "com.google.Gmail": "Gmail", "com.google.ios.youtube": "YouTube", "com.spotify.client": "Spotify", "com.atebits.Tweetie2": "X",
  "com.microsoft.Office.Outlook": "Outlook", "com.microsoft.skype.teams": "Teams", "com.linkedin.LinkedIn": "LinkedIn", "com.zhiliaoapp.musically": "TikTok",
  "com.tencent.xin": "WeChat", "com.shopee.tw": "Shopee", "com.ubercab.UberEats": "Uber Eats", "com.foodpanda.foodpanda": "foodpanda",
};
function appName(id) {
  if (!id) return "iPhone";
  if (APPS[id]) return APPS[id];
  const last = id.split(".").pop();
  return last ? last.charAt(0).toUpperCase() + last.slice(1) : id;
}

// ---- AMS ----
const PLAYER = { name: 0, playback: 1, volume: 2 }, TRACK = { artist: 0, album: 1, title: 2, duration: 3 };
// Entity Update writes: what to be told about
const WATCH_PLAYER = hex([0, PLAYER.name, PLAYER.playback, PLAYER.volume]);
const WATCH_TRACK = hex([2, TRACK.artist, TRACK.album, TRACK.title, TRACK.duration]);
// AMS has no "go to this time": skipping jumps by an amount the playing app chooses (YouTube: 10 s)
const REMOTE = { play: 0, pause: 1, toggle: 2, next: 3, prev: 4, volup: 5, voldown: 6, skipfwd: 9, skipback: 10 };
// Remote Command notification: the commands the playing app takes now -> their names here
const supported = h => [...bytes(h)].map(id => Object.keys(REMOTE).find(k => REMOTE[k] === id)).filter(Boolean);

// one Entity Update -> the now-playing state after it; at = when it arrived (elapsed time counts from there)
function applyEntity(state, h, at = Date.now()) {
  const b = bytes(h);
  if (b.length < 3) return state;
  const v = b.subarray(3).toString("utf8"), s = { ...state };
  if (b[0] === 0) {
    if (b[1] === PLAYER.name) s.player = v;
    else if (b[1] === PLAYER.playback) {
      const [st, rate, elapsed] = v.split(",").map(Number);
      s.playing = st === 1 && (rate || 0) > 0;
      s.rate = Number.isFinite(rate) ? rate : 0;
      s.elapsed = Number.isFinite(elapsed) ? elapsed : 0;
      s.at = at;
    } else if (b[1] === PLAYER.volume) s.volume = Number(v);
  } else if (b[0] === 2) {
    if (b[1] === TRACK.artist) s.artist = v;
    else if (b[1] === TRACK.album) s.album = v;
    else if (b[1] === TRACK.title) s.title = v;
    else if (b[1] === TRACK.duration) s.duration = Number(v) || 0;
  }
  return s;
}
// Entity Attribute: the whole current value of one attribute. iOS sends most details only when they change,
// so they are read once on connecting; a value cut short in an Entity Update (flag 1) is read the same way.
const READ_NOW = [[2, TRACK.title], [2, TRACK.artist], [2, TRACK.album], [2, TRACK.duration], [0, PLAYER.name], [0, PLAYER.volume]].map(hex);
const truncated = h => { const b = bytes(h); return b.length >= 3 && !!(b[2] & 1) ? hex([b[0], b[1]]) : null; };
// an Entity Attribute answer: q is what was asked ("0202" = track title), h the value
const applyAttribute = (state, q, h, at) => (/^[0-9a-f]{4}$/i.test(q || "") ? applyEntity(state, q + "00" + (bytes(h).length ? h : ""), at) : state);

// where playback is now, in seconds
const position = (s, now = Date.now()) => Math.max(0, Math.min(s.duration || Infinity, (s.elapsed || 0) + (s.playing ? (s.rate || 1) * (now - (s.at || now)) / 1000 : 0)));

module.exports = { parseNotificationSource, askAttributes, performAction, clearable, DataSource, ancsDate, appName, applyEntity, applyAttribute, truncated, supported, position, WATCH_PLAYER, WATCH_TRACK, READ_NOW, REMOTE, CATEGORIES };
