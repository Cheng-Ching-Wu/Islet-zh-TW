// iPhone tab (zh-TW fork): what the paired iPhone plays, with its controls, and its recent notifications.
// The main process talks to the phone (src/iphone.js); notch.js calls connect() once and open() when the tab shows.
(() => {
  const $ = id => document.getElementById(id);
  const tr = (text, vars) => window.I18N.tr(text, vars);
  const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const PLAY = '<path d="m7 4 13 8-13 8z"/>', PAUSE = '<path d="M7 4h3v16H7zM14 4h3v16h-3z"/>';
  const PHONE = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/></svg>';

  let state = { enabled: false, status: "off", name: "", media: null, notes: [] };
  let got = 0;          // when state arrived: the position counts on from there
  let tick = null, busy = false;

  const STATUS = {
    off: () => tr("Not connected"),
    searching: () => tr("Looking for your iPhone…"),
    connected: () => tr("Connected to {name}", { name: state.name || "iPhone" }),
    away: () => tr("{name} is out of range", { name: state.name || "iPhone" }),
    nophone: () => tr("No paired iPhone found"),
    nobt: () => tr("This computer has no Bluetooth LE"),
    radiooff: () => tr("Bluetooth is off"),
    error: () => tr("Couldn't reach the iPhone. Trying again…"),
  };

  const clock = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
  function ago(ms, now = Date.now()) {
    const s = Math.max(0, Math.round((now - ms) / 1000));
    if (s < 60) return tr("now");
    if (s < 3600) return tr("{n}m", { n: Math.round(s / 60) });
    if (s < 86400) return tr("{n}h", { n: Math.round(s / 3600) });
    return new Date(ms).toLocaleDateString(window.I18N.locale(), { month: "numeric", day: "numeric" });
  }

  function drawHeader() {
    const s = !state.enabled ? "off" : state.status === "off" ? "searching" : state.status;
    $("ipStatus").textContent = (STATUS[s] || STATUS.error)();
    $("ipToggle").textContent = state.enabled ? tr("Disconnect") : tr("Connect");
    $("ipToggle").disabled = busy;
    $("ipIntro").hidden = state.enabled && state.status === "connected";
  }

  // where the track is now: the main process's position plus the time since it sent it
  const position = m => Math.min(m.duration || Infinity, m.position + (m.playing ? (m.rate || 1) * (Date.now() - got) / 1000 : 0));
  function drawNow() {
    const m = state.media;
    const show = state.enabled && state.status === "connected" && !!m && !!(m.title || m.duration);
    $("ipNow").hidden = !show;
    if (!show) return;
    $("ipTitle").textContent = m.title || tr("Unknown title");
    $("ipArtist").textContent = [m.artist, m.album].filter(Boolean).join(" · ");
    $("ipPlayer").textContent = m.player || "";
    $("ipPlay").querySelector("svg").innerHTML = m.playing ? PAUSE : PLAY;
    // skipping only shows when the playing app takes it (or the iPhone hasn't said yet)
    for (const k of ["skipback", "skipfwd"]) document.querySelector(`#ipNow [data-ip="${k}"]`).hidden = !!state.commands && !state.commands.includes(k);
    $("ipPlay").setAttribute("aria-label", m.playing ? tr("Pause") : tr("Play"));
    drawTime();
  }
  function drawTime() {
    const m = state.media;
    if (!m || $("ipNow").hidden) return;
    const at = position(m);
    $("ipPos").textContent = clock(at);
    $("ipDur").textContent = m.duration ? clock(m.duration) : "";
    $("ipFill").style.width = m.duration ? Math.min(100, (100 * at) / m.duration).toFixed(2) + "%" : "0%";
  }

  let clearing = false, cleared = false; // "Clear all" plays out before the list is drawn again
  const GONE_MS = 320;
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  function drawNotes() {
    if (clearing) return;
    const list = $("ipList"), notes = state.enabled ? state.notes : [];
    $("ipNotesH").hidden = !state.enabled || state.status !== "connected";
    $("ipClear").hidden = !notes.length;
    // one that went away (its Clear pressed here, or cleared on the iPhone) slides out and the rest close up,
    // then the list is drawn from the state as it is by then
    const keep = new Set(notes.map(n => String(n.uid)));
    const gone = [...list.querySelectorAll(".ip-note:not(.ip-gone):not(.ip-out)")].filter(li => !keep.has(li.dataset.uid));
    if (gone.length && list.offsetParent !== null && !calm()) {
      for (const li of gone) li.style.setProperty("--h", li.offsetHeight + "px");
      for (const li of gone) li.classList.add("ip-gone");
      clearing = true;
      setTimeout(() => { clearing = false; if (!notes.length) cleared = true; drawNotes(); }, GONE_MS + 20);
      return;
    }
    if (!notes.length) {
      list.replaceChildren(...(state.enabled && state.status === "connected" ? [make("li", { className: cleared ? "ip-empty ip-fresh" : "ip-empty", textContent: tr("No notifications on your iPhone") })] : []));
      cleared = false;
      return;
    }
    const now = Date.now();
    list.replaceChildren(...notes.map(n => {
      const acts = [];
      for (const [label, negative] of [[n.positive, false], [n.negative, true]]) {
        if (!label) continue;
        const b = make("button", { type: "button", className: negative ? "link ip-neg" : "link", textContent: label });
        b.onclick = () => {
          for (const x of acts) x.disabled = true; // pressed: the iPhone answers by removing it, or with a new state
          window.bridge.iphoneCmd("action", { uid: n.uid, negative });
        };
        acts.push(b);
      }
      const li = make("li", { className: "ip-note" },
        make("div", { className: "ip-note-top" }, make("b", { textContent: n.app }), make("time", { textContent: ago(n.time, now) })),
        ...(n.title ? [make("p", { className: "ip-note-title", textContent: n.subtitle ? `${n.title} · ${n.subtitle}` : n.title })] : []),
        ...(n.body ? [make("p", { className: "ip-note-body", textContent: n.body })] : []),
        ...(acts.length ? [make("div", { className: "ip-acts" }, ...acts)] : []));
      li.dataset.uid = n.uid;
      return li;
    }));
  }

  function draw() { drawHeader(); drawNow(); drawNotes(); }

  // each one slides out to the right, a little after the one above; then the empty list fades in
  const OUT_MS = 260, STEP_MS = 35, MAX_STEPS = 8;
  function clearAll() {
    if (clearing) return;
    const items = [...$("ipList").querySelectorAll(".ip-note")];
    window.bridge.iphoneCmd("clear");
    state = { ...state, notes: [] };           // main's answer, which may already hold a newer one, replaces this
    $("ipClear").hidden = true;
    const finish = () => { clearing = false; cleared = true; drawNotes(); };
    if (!items.length || calm()) return finish();
    clearing = true;
    items.forEach((li, i) => { li.style.setProperty("--i", Math.min(i, MAX_STEPS)); li.classList.add("ip-out"); });
    setTimeout(finish, OUT_MS + Math.min(items.length - 1, MAX_STEPS) * STEP_MS + 20);
  }

  function set(s) { state = s; got = Date.now(); draw(); }

  const visible = () => { const p = $("iphonePanel"); return !!p && !p.hidden && p.offsetParent !== null; };
  async function open() {
    set(await window.bridge.iphoneState());
    clearInterval(tick);
    tick = setInterval(() => { if (visible()) drawTime(); else { clearInterval(tick); tick = null; } }, 1000);
  }

  // a new notification from the iPhone, for notch.js to pop up
  const popup = n => ({ app: n.app, title: n.title, body: n.body, svg: PHONE, color: "#2c2c2e", panel: "iphonePanel" });

  function connect({ toast }) {
    window.bridge.onIphone(set);
    window.bridge.onIphoneNotif(n => toast(popup(n)));
    $("ipToggle").onclick = async () => {
      busy = true; drawHeader();
      try { set(await window.bridge.iphoneEnable(!state.enabled)); } finally { busy = false; drawHeader(); }
    };
    for (const b of document.querySelectorAll("#ipNow [data-ip]")) b.onclick = () => window.bridge.iphoneCmd(b.dataset.ip);
    // here and on the iPhone (iphone.js leaves calls alone)
    $("ipClear").onclick = clearAll;
  }

  window.IphonePanel = { connect, open, popup, clock, ago };
})();
