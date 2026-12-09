(() => {
  const { tr, locale } = window.I18N;
  const api = window.settings;
  const el = id => document.getElementById(id);
  const calendarSave = el("calendarSave"), calendarAdd = el("calendarAdd");
  const sourcesNode = el("calendarSources");
  let rows = [], savedSources = null, savedRows = "", savingCalendars = null, state;
  const collect = () => rows.map(row => ({ name: row.name.value.trim(), url: row.url.value.trim(), enabled: row.enabled.checked }));

  function setStatus(message) { el("status").textContent = message; }
  function errorMessage(error) { return tr("Couldn't save: {error}", { error: error.message.replace(/^.*Error: /, "") }); }
  function translate() {
    for (const row of rows) translateRow(row);
    drawCalendarStatus();
  }

  const calendarTime = start => new Date(start).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
  function rowStatus(row) {
    if (!row.enabled.checked) return tr("Disabled");
    const i = savedSources?.findIndex(source => source.url === row.url.value.trim() && source.enabled) ?? -1;
    if (i < 0) return tr("Save to start syncing");
    const report = state?.statuses[i];
    if (!report || report.state === "checking") return tr("Checking calendar…");
    if (report.state === "error") return report.http ? tr("Sync failed (HTTP {code})", { code: report.http }) : tr("Calendar connection failed.");
    if (report.state === "invalid") return tr("The response is not an iCalendar feed");
    return report.event ? tr("Next: {title} at {time}", { title: report.event.title, time: calendarTime(report.event.start) }) : tr("No upcoming event");
  }
  function drawCalendarStatus() {
    for (const row of rows) row.status.textContent = rowStatus(row);
    const event = state?.event;
    el("calendarStatus").textContent = event
      ? tr("Next: {title} at {time}", { title: event.title, time: calendarTime(event.start) })
      : tr("No upcoming event (or calendar off).");
  }
  function translateRow(row) {
    row.name.placeholder = tr("Calendar name");
    row.name.setAttribute("aria-label", tr("Calendar name"));
    row.url.placeholder = tr("Private iCal / ICS link");
    row.url.setAttribute("aria-label", tr("Private iCal / ICS link"));
    row.enabled.setAttribute("aria-label", tr("Enable calendar"));
    row.remove.textContent = tr("Remove");
  }
  function addRow(source = { name: "", url: "", enabled: true }) {
    const node = document.createElement("div");
    node.className = "calendar-source";
    const name = Object.assign(document.createElement("input"), { type: "text", maxLength: 80, value: source.name || (source.url ? tr("Calendar") : "") });
    const url = Object.assign(document.createElement("input"), { type: "text", maxLength: 4096, value: source.url, spellcheck: false, autocomplete: "off" });
    const enabled = Object.assign(document.createElement("input"), { type: "checkbox", checked: source.enabled });
    const remove = Object.assign(document.createElement("button"), { type: "button" });
    const status = document.createElement("small");
    url.className = "calendar-address";
    const row = { node, name, url, enabled, remove, status };
    remove.onclick = () => {
      rows = rows.filter(value => value !== row);
      node.remove(); calendarAdd.focus(); drawCalendarStatus();
    };
    url.oninput = enabled.onchange = drawCalendarStatus;
    node.append(name, enabled, remove, url, status);
    sourcesNode.append(node);
    rows.push(row);
    translateRow(row);
    return row;
  }
  function setCalendars(list) {
    savedSources = list;
    rows = [];
    sourcesNode.replaceChildren();
    for (const source of list) addRow(source);
    savedRows = JSON.stringify(collect());
    drawCalendarStatus();
  }
  function enableCalendarForm() {
    calendarAdd.disabled = calendarSave.disabled = !savedSources || !!savingCalendars;
    for (const row of rows) for (const field of [row.name, row.url, row.enabled, row.remove]) field.disabled = !!savingCalendars;
  }
  calendarAdd.onclick = () => { addRow().name.focus(); drawCalendarStatus(); };
  function saveCalendars() {
    if (savingCalendars) return savingCalendars;
    savingCalendars = Promise.resolve().then(async () => {
      try {
        const result = await api.saveCalendarSources(collect());
        state = result.state; setCalendars(result.sources); setStatus(tr("Saved."));
        return true;
      } catch (error) { setStatus(errorMessage(error)); return false; }
      finally { savingCalendars = null; enableCalendarForm(); }
    });
    enableCalendarForm();
    return savingCalendars;
  }
  calendarSave.onclick = saveCalendars;
  api.onCalendarStatus(value => { state = value; drawCalendarStatus(); });
  window.settingsEditors = {
    load(data) {
      state = data.calendarState;
      setCalendars(data.calendarSources); translate(); enableCalendarForm();
    },
    translate,
    flush: () => savingCalendars || (!savedSources || JSON.stringify(collect()) === savedRows ? true : saveCalendars()),
  };
  translate();
  enableCalendarForm();
})();
