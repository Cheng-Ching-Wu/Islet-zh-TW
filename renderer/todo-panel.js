(() => {
  const { tr, locale } = window.I18N;
  const { deadline, deadlineState, setDone, reminderAt, reminderKey, dueReminders, dueSnoozes, parseQuickAdd } = window.TodoModel;
  const $ = id => document.getElementById(id);
  const node = (tag, props) => Object.assign(document.createElement(tag), props);
  const button = (text, title = text, className = "link") => {
    const b = node("button", { type: "button", className, title, textContent: text });
    b.setAttribute("aria-label", title);
    return b;
  };
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const newTask = text => ({ id: id(), text, done: false, at: Date.now() });
  const key = (parent, task) => parent === task ? parent.id : `${parent.id}/${task.id}`;
  let tasks = [], operations = Promise.resolve(), tab = "open", dragging = null, editor = null;

  function queue(run) {
    const operation = operations.then(run).catch(error => {
      showError(error.message);
      return false;
    });
    operations = operation;
    return operation;
  }
  function showError(error) {
    $("todoErr").hidden = !error;
    if (error) $("todoErr").textContent = tr("Not saved ({error})", { error });
  }
  const load = () => queue(async () => { tasks = await window.bridge.todosGet(); draw(); });
  // the change is applied to the stored list, not the one on screen: sync may have brought changes since
  function save(change) {
    return queue(async () => {
      const result = await window.bridge.todosSave(change(await window.bridge.todosGet()));
      showError(result.ok ? "" : result.error);
      if (!result.ok) return false;
      tasks = result.value;
      draw();
      return true;
    });
  }
  // ---- delete with undo: change(list) returns the list without the items and how to put them back ----
  let undo = null, undoTimer;
  function dropUndo() {
    undo = null;
    clearTimeout(undoTimer);
    $("todoUndo").hidden = true;
  }
  function removeWithUndo(change, message) {
    let restore;
    return save(list => { const result = change(list); restore = result.restore; return result.list; }).then(ok => {
      if (!ok || !restore) return ok;
      undo = restore;
      $("todoUndoText").textContent = message;
      $("todoUndo").hidden = false;
      clearTimeout(undoTimer);
      undoTimer = setTimeout(dropUndo, 8000);
      return ok;
    });
  }
  function runUndo() {
    const restore = undo;
    dropUndo();
    if (restore) save(restore);
  }
  const insertAt = (list, index, item) => list.some(other => other.id === item.id) ? list : [...list.slice(0, index), item, ...list.slice(index)];
  function removeTask(parent, task) {
    removeWithUndo(list => {
      if (parent === task) {
        const index = list.findIndex(other => other.id === task.id);
        if (index < 0) return { list };
        const removed = list[index];
        return { list: list.filter(other => other !== removed), restore: now => insertAt(now, index, removed) };
      }
      const owner = list.find(other => other.id === parent.id), index = owner ? owner.children.findIndex(child => child.id === task.id) : -1;
      if (index < 0) return { list };
      const removed = owner.children[index];
      return {
        list: list.map(other => other === owner ? { ...owner, children: owner.children.filter(child => child !== removed) } : other),
        restore: now => now.map(other => other.id === parent.id ? { ...other, children: insertAt(other.children || [], index, removed) } : other),
      };
    }, tr("Deleted “{name}”", { name: task.text }));
  }
  function clearDone() {
    const count = tasks.filter(task => task.done).length;
    removeWithUndo(list => {
      const removed = list.map((task, index) => [index, task]).filter(([, task]) => task.done);
      return { list: list.filter(task => !task.done), restore: now => removed.reduce((out, [index, task]) => insertAt(out, Math.min(index, out.length), task), now) };
    }, tr("Cleared {n} completed tasks", { n: count }));
  }

  // ---- deadline reminders: shown by notch.js (TodoPanel.notify); keys already shown are kept in localStorage ----
  const REMINDED = "todoReminded";
  const reminded = () => { try { return new Set(JSON.parse(localStorage.getItem(REMINDED)) || []); } catch { return new Set(); } };
  function markReminded(keys) {
    const live = new Set();
    for (const task of tasks) for (const item of [task, ...(task.children || [])]) if (item.due) live.add(reminderKey(item));
    const kept = [...reminded(), ...keys].filter(k => live.has(k)); // forget deleted tasks and old deadlines
    localStorage.setItem(REMINDED, JSON.stringify([...new Set(kept)]));
  }
  // "Snooze 10 min" on a reminder; kept in localStorage too, so a restart doesn't lose it
  const SNOOZED = "todoSnoozed", SNOOZE_MS = 10 * 60000;
  const snoozed = () => { try { return JSON.parse(localStorage.getItem(SNOOZED)) || {}; } catch { return {}; } };
  // from settings, through the theme; none until it arrives, so a start never reminds with the wrong timing
  let remindSettings = null, loaded = false;
  function checkReminders() {
    if (!remindSettings || !loaded) return;
    const fresh = dueReminders(tasks, Date.now(), reminded(), remindSettings);
    const waiting = snoozed(), again = dueSnoozes(tasks, Date.now(), waiting);
    if (Object.keys(waiting).length !== Object.keys(again.keep).length) localStorage.setItem(SNOOZED, JSON.stringify(again.keep));
    const due = [...fresh, ...again.due];
    if (!due.length) return;
    markReminded(fresh.map(reminderKey)); // with reminders off they are passed over, so turning them on doesn't bring a pile
    if (remindSettings.on) for (const task of due) window.TodoPanel.notify?.(task, deadlineLabel(task.due, false, new Date()).text);
  }

  const update = (parentId, mutate) => save(list => list.map(parent => parent.id === parentId ? mutate(parent) : parent));
  function updateTask(parent, task, mutate) {
    return update(parent.id, current => parent === task ? mutate(current)
      : { ...current, children: current.children.map(child => child.id === task.id ? mutate(child) : child) });
  }
  function toggleEditor(parent, task, mode) {
    const target = key(parent, task);
    editor = editor?.target === target && editor.mode === mode ? null : { target, mode };
    draw();
    reloadIfPending();
    const field = editor && $("todoList").querySelector("input[data-task-editor], [data-task-editor] input, [data-task-editor] button");
    field?.focus();
    if (field?.classList.contains("tinline")) field.select();
  }
  function closeEditor() {
    editor = null;
    draw();
    reloadIfPending();
  }
  // sync changed the list: reload, but not under an open editor (it would lose what is being typed)
  let reloadPending = false;
  function reloadIfPending() {
    if (!reloadPending || editor) return;
    reloadPending = false;
    load().then(checkReminders);
  }
  window.bridge.onTodosChanged(() => { reloadPending = true; reloadIfPending(); });
  function detailForm(parent, task) {
    const activeEditor = editor;
    const form = node("form", { className: "todo-editor" });
    form.dataset.taskEditor = "";
    const cancel = button(tr("Cancel"));
    cancel.onclick = closeEditor;
    const submit = node("button", { type: "submit", className: "link", textContent: tr("Save") });
    {
      const date = node("input", { type: "date", required: true, value: task.due?.date || "" });
      const time = node("input", { type: "time", value: task.due?.time || "" });
      const clear = button(tr("Clear deadline"));
      for (const [text, field] of [[tr("Deadline date"), date], [tr("Deadline time (optional)"), time]]) {
        const label = node("label", { textContent: text });
        label.append(field);
        form.append(label);
      }
      const apply = async due => {
        const result = await updateTask(parent, task, current => ({ ...current, due }));
        // a deadline set after its reminder time: the person knows, no pop-up right away
        if (result && due && reminderAt(due, remindSettings || undefined) <= Date.now()) markReminded([reminderKey({ ...task, due })]);
        if (result && editor === activeEditor) closeEditor();
        return result;
      };
      clear.hidden = !task.due;
      clear.onclick = () => apply(null);
      form.append(submit, clear, cancel);
      form.commit = () => {
        if (date.value === (task.due?.date || "") && time.value === (task.due?.time || "")) return true;
        const due = deadline({ date: date.value, time: time.value });
        return due ? apply(due) : false;
      };
    }
    form.onsubmit = event => { event.preventDefault(); form.commit(); };
    form.onkeydown = event => {
      if (event.key === "Escape") { event.stopPropagation(); closeEditor(); }
    };
    return form;
  }
  // edit in place: the task's text becomes an input; Enter or leaving it saves, Escape cancels
  function inlineInput(parent, task, span) {
    const input = node("input", { type: "text", className: "tinline", maxLength: 200, autocomplete: "off", spellcheck: false, value: task.text });
    input.setAttribute("aria-label", tr("Edit task"));
    input.dataset.taskEditor = "";
    let finished = false;
    const finish = async save => {
      if (finished) return true;
      finished = true;
      const text = input.value.trim(), changed = save && text && text !== task.text, refocus = document.activeElement === input;
      editor = null;
      // swap back in place rather than redrawing, so a click that caused the blur still lands
      const row = input.closest(".todo");
      span.textContent = changed ? text : task.text;
      input.replaceWith(span);
      if (row) row.draggable = !task.done;
      if (refocus) row?.querySelector(".tmenu")?.focus();
      if (changed) return updateTask(parent, task, current => ({ ...current, text })).finally(reloadIfPending);
      reloadIfPending();
      return true;
    };
    input.commit = () => finish(true);
    input.onkeydown = event => {
      if (event.key === "Enter") { event.preventDefault(); finish(true); }
      else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(false); }
    };
    input.onblur = () => finish(true);
    return input;
  }
  // a new subtask, typed in place after its parent's subtasks. Enter adds it (a written date or time becomes
  // its deadline) and opens the next one; Esc, or leaving it empty, stops; leaving it with text adds it.
  function childRow(parent) {
    const li = node("li", { className: "todo-group" });
    const row = node("div", { className: "todo tnewrow" });
    const box = node("span", { className: "tcheck tghost" });
    box.setAttribute("aria-hidden", "true");
    const input = node("input", { type: "text", className: "tinline tnew", maxLength: 200, autocomplete: "off", spellcheck: false, placeholder: tr("New subtask") });
    input.setAttribute("aria-label", tr("New subtask"));
    input.dataset.taskEditor = "";
    const label = node("div", { className: "tlabel" });
    label.append(input);
    row.append(box, label);
    li.append(row);
    let finished = false; // also set while saving: the redraw that follows removes this input (and blurs it)
    async function add(value) {
      const { text, due } = parseQuickAdd(value);
      const child = { ...newTask(text), due };
      const ok = await update(parent.id, current => ({ ...current, done: false, collapsed: false, children: [...(current.children || []), child] }));
      if (ok && due && reminderAt(due, remindSettings || undefined) <= Date.now()) markReminded([reminderKey(child)]);
      return ok;
    }
    // stop adding: take the row away in place (no redraw, so a click that caused the blur still lands)
    function close() {
      finished = true;
      editor = null;
      const list = li.parentElement;
      li.remove();
      if (list && !list.children.length) list.remove();
      $("todoList").querySelector(`[data-key="${parent.id}"] .tmenu`)?.setAttribute("aria-expanded", "false");
    }
    async function stop(save) {
      if (finished) return true;
      const value = input.value.trim();
      close();
      const ok = save && value ? await add(value) : true;
      reloadIfPending();
      return ok;
    }
    input.commit = () => stop(true);
    input.onkeydown = async event => {
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation();
        await stop(false);
        $("todoList").querySelector(`[data-key="${parent.id}"] .tadd`)?.focus();
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (finished) return;
        if (!input.value.trim()) { await stop(false); return; }
        finished = true;
        input.readOnly = true;
        if (await add(input.value.trim())) {
          // the redraw made a fresh row: carry on there, unless another control took focus while saving
          const other = document.activeElement;
          if (other && other !== document.body && other !== input && editor?.mode === "child") { editor = null; draw(); reloadIfPending(); }
          else $("todoList").querySelector(".tnew")?.focus();
        } else { finished = false; input.readOnly = false; }
      }
    };
    input.onblur = () => stop(true); // ignored while saving (finished)
    return li;
  }
  function menus(parent, task) {
    const div = node("div", { className: "todo-editor" });
    div.dataset.taskEditor = "";
    const actions = [[tr("Set deadline"), "date"], [tr("Edit task"), "text"]];
    if (parent === task) actions.push([tr("Add subtask"), "child"]);
    for (const [label, mode] of actions) {
      const b = button(label);
      b.onclick = () => toggleEditor(parent, task, mode);
      div.append(b);
    }
    return div;
  }

  function deadlineLabel({ date, time }, done, now) {
    const state = done ? "upcoming" : deadlineState({ date, time }, now);
    const day = new Date(date + "T00:00:00Z").toLocaleDateString(locale(), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
    const value = time ? `${day} ${time}` : day;
    const text = state === "overdue" ? tr("Overdue · {date}", { date: value })
      : state === "today" ? (time ? tr("Due today · {time}", { time }) : tr("Due today")) : value;
    return { state, value, text };
  }
  function refreshDeadlines() {
    const now = new Date();
    for (const badge of $("todoList").querySelectorAll(".tdue")) {
      const { date, time, done } = badge.dataset;
      const { state, value, text } = deadlineLabel({ date, time }, done === "true", now);
      badge.dataset.state = state;
      badge.title = value;
      badge.textContent = text;
    }
  }
  function item(parent, task) {
    const top = parent === task, children = task.children || [];
    const li = node("li", { className: "todo-group" });
    li.dataset.key = key(parent, task);
    const row = node("div", { className: task.done ? "todo done" : "todo", draggable: !task.done });
    const check = button("", task.text, "tcheck");
    check.setAttribute("role", "checkbox");
    check.setAttribute("aria-checked", task.done);
    check.onclick = async () => {
      const updated = await update(parent.id, current => {
        const item = top ? current : current.children.find(child => child.id === task.id);
        return item ? setDone(current, top ? null : task.id, !item.done) : current;
      });
      if (updated) ($("todoList").querySelector(`[data-key="${li.dataset.key}"] .tcheck`) || $("todoTabs").querySelector('[aria-selected="true"]'))?.focus();
    };
    const text = node("span", { className: "ttext", textContent: task.text, title: tr("Double-click to edit") });
    text.ondblclick = () => toggleEditor(parent, task, "text");
    const label = node("div", { className: "tlabel" });
    const inline = editor?.target === li.dataset.key && editor.mode === "text";
    label.append(inline ? inlineInput(parent, task, text) : text);
    if (inline) row.draggable = false; // dragging would grab the row while selecting text
    // not done: the deadline; done: when it was completed instead
    if (task.due && !task.done) {
      const badge = button("", tr("Set deadline"), "tdue");
      Object.assign(badge.dataset, task.due, { done: task.done });
      badge.onclick = () => toggleEditor(parent, task, "date");
      label.append(badge);
    }
    if (task.done && task.doneAt) {
      const at = new Date(task.doneAt);
      // under a day heading (Completed tab) the day is already shown
      const time = tab === "done" && top ? at.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) : at.toLocaleString(locale(), { year: at.getFullYear() === new Date().getFullYear() ? undefined : "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
      label.append(node("span", { className: "tdoneat", textContent: tr("Completed {time}", { time }), title: at.toLocaleString(locale()) }));
    }
    const menu = button("⋯", tr("Task options"), "tmenu");
    menu.setAttribute("aria-expanded", editor?.target === li.dataset.key && !inline);
    menu.onclick = () => toggleEditor(parent, task, "menu");
    const remove = button("×", tr("Remove {name}", { name: task.text }), "lx");
    remove.onclick = () => removeTask(parent, task);
    const adding = top && editor?.target === li.dataset.key && editor.mode === "child";
    if (adding) menu.setAttribute("aria-expanded", "false"); // the new row is in the list, not under the menu
    row.append(check, label);
    if (top && children.length) {
      const count = tr("{done} of {total} subtasks", { done: children.filter(child => child.done).length, total: children.length });
      const toggle = button(`${task.collapsed ? "▸" : "▾"} ${children.filter(child => child.done).length}/${children.length}`, count, "tfold");
      toggle.setAttribute("aria-expanded", !task.collapsed);
      toggle.onclick = async () => {
        if (await update(task.id, current => ({ ...current, collapsed: !current.collapsed }))) {
          $("todoList").querySelector(`[data-key="${task.id}"] .tfold`)?.focus();
        }
      };
      row.append(toggle);
    }
    if (top) {
      const plus = button("+", tr("Add subtask"), "tadd");
      plus.onclick = () => toggleEditor(parent, task, "child");
      row.append(plus);
    }
    row.append(menu, remove);
    if (!task.done) wireDrag(row, task.id, top ? null : parent.id);
    li.append(row);
    if (editor?.target === li.dataset.key && !inline && !adding) li.append(editor.mode === "menu" ? menus(parent, task) : detailForm(parent, task));
    // adding a subtask shows them even when folded, with the new row last
    if ((children.length && !task.collapsed) || adding) {
      const list = node("ul", { className: "tchildren" });
      list.append(...children.map(child => item(parent, child)));
      if (adding) list.append(childRow(parent));
      li.append(list);
    }
    return li;
  }
  // reorder by dragging: tasks among tasks, subtasks among the subtasks of the same task (never across)
  function wireDrag(row, target, parentId) {
    row.ondragstart = event => {
      event.stopPropagation();
      dragging = { id: target, parentId };
      event.dataTransfer.effectAllowed = "move";
      row.classList.add("dragging");
    };
    row.ondragend = () => { dragging = null; row.classList.remove("dragging"); };
    row.ondragover = event => {
      if (dragging && dragging.id !== target && dragging.parentId === parentId) { event.preventDefault(); event.stopPropagation(); row.classList.add("over"); }
    };
    row.ondragleave = () => row.classList.remove("over");
    row.ondrop = event => {
      event.preventDefault();
      row.classList.remove("over");
      const source = dragging?.parentId === parentId ? dragging.id : null;
      if (!source || source === target) return;
      const move = list => {
        const from = list.findIndex(task => task.id === source), to = list.findIndex(task => task.id === target);
        if (from < 0 || to < 0) return list;
        const next = [...list];
        next.splice(to, 0, next.splice(from, 1)[0]);
        return next;
      };
      save(list => parentId ? list.map(task => task.id === parentId ? { ...task, children: move(task.children || []) } : task) : move(list));
    };
  }
  // Completed tab: latest first, one heading per day; tasks done before times were kept go last, under "Earlier"
  const dayKey = time => { const d = new Date(time); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  function dayLabel(time) {
    const now = new Date(), yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (dayKey(time) === dayKey(now)) return tr("Today");
    if (dayKey(time) === dayKey(yesterday)) return tr("Yesterday");
    const d = new Date(time);
    return d.toLocaleDateString(locale(), { year: d.getFullYear() === now.getFullYear() ? undefined : "numeric", month: "short", day: "numeric", weekday: "short" });
  }
  function doneByDay(done) {
    const sorted = [...done].sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)); // stable: no time keeps list order
    const out = [];
    let last = null;
    for (const task of sorted) {
      const group = task.doneAt ? dayKey(task.doneAt) : "earlier";
      if (group !== last) {
        last = group;
        const heading = node("li", { className: "tday", textContent: task.doneAt ? dayLabel(task.doneAt) : tr("Earlier") });
        heading.setAttribute("role", "presentation");
        out.push(heading);
      }
      out.push(item(task, task));
    }
    return out;
  }
  function draw() {
    const open = tasks.filter(task => !task.done), done = tasks.filter(task => task.done);
    $("todoCount").textContent = open.length ? tr("{n} left", { n: open.length }) : tasks.length ? tr("All done") : "";
    $("todoClearDone").hidden = !done.length;
    const counts = { open: open.length, done: done.length };
    for (const b of $("todoTabs").children) {
      const name = b.dataset.tab;
      b.firstElementChild.textContent = tr(name === "done" ? "Completed" : "Not done");
      b.lastElementChild.textContent = counts[name] || "";
      b.setAttribute("aria-selected", name === tab);
      b.tabIndex = name === tab ? 0 : -1;
    }
    const shown = tab === "done" ? done : open;
    const items = tab === "done" ? doneByDay(done) : shown.map(task => item(task, task));
    if (!shown.length) {
      const empty = tab === "done" ? "No completed tasks yet." : tasks.length ? "All done" : "Nothing to do. Add a task above.";
      items.push(node("li", { className: "tempty", textContent: tr(empty) }));
    }
    $("todoList").replaceChildren(...items);
    refreshDeadlines();
    window.TodoPanel?.changed?.();
  }
  // a date or time written in the new task becomes its deadline (TodoModel.parseQuickAdd); shown before Enter
  function showParsed() {
    const value = $("todoText").value.trim(), { text, due } = value ? parseQuickAdd(value) : {};
    $("todoParse").hidden = !due;
    if (due) $("todoParse").textContent = tr("“{text}” · due {when}", { text, when: deadlineLabel(due, false, new Date()).value });
  }
  async function saveNewTask() {
    const input = $("todoText"), value = input.value;
    if (!value.trim()) return true;
    const { text, due } = parseQuickAdd(value.trim());
    const task = { ...newTask(text), due };
    const saved = await save(list => [...list, task]);
    if (saved && due && reminderAt(due, remindSettings || undefined) <= Date.now()) markReminded([reminderKey(task)]);
    if (saved && input.value === value) { input.value = ""; showParsed(); }
    return saved;
  }
  $("todoAdd").onsubmit = event => { event.preventDefault(); saveNewTask(); };
  $("todoText").oninput = showParsed;
  $("todoText").onkeydown = event => {
    if (event.key === "Escape" && $("todoText").value) { event.stopPropagation(); $("todoText").value = ""; showParsed(); }
  };
  function selectTab(name) {
    if (name === tab) return;
    tab = name;
    draw();
    $("todoTabs").querySelector(`[data-tab="${name}"]`)?.focus();
  }
  $("todoTabs").onclick = event => {
    const b = event.target.closest("[data-tab]");
    if (b) selectTab(b.dataset.tab);
  };
  $("todoTabs").onkeydown = event => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      selectTab(tab === "open" ? "done" : "open");
    }
  };
  $("todoClearDone").onclick = clearDone;
  $("todoUndoBtn").onclick = runUndo;
  // Ctrl+Z in the panel, except while typing (the field's own undo)
  $("todoPanel").addEventListener("keydown", event => {
    if (!undo || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z" || event.target.matches("input, textarea")) return;
    event.preventDefault();
    runUndo();
  });
  setInterval(() => { refreshDeadlines(); checkReminders(); }, 30000);
  // loaded at start, not only when the panel opens, so reminders work with it closed
  load().then(() => { loaded = true; checkReminders(); });
  window.TodoPanel = {
    open: load, localize: draw, notify: null,
    // the Today panel (renderer/today-panel.js): the list as loaded, told after each draw; checking off goes through the save queue
    list: () => tasks, changed: null,
    toggle(taskId, childId = null) {
      return update(taskId, current => {
        const item = childId ? current.children?.find(child => child.id === childId) : current;
        return item ? setDone(current, childId, !item.done) : current;
      });
    },
    // the reminder pop-up's buttons (notch.js)
    complete(id) {
      const parent = tasks.find(task => task.id === id || task.children?.some(child => child.id === id));
      return parent ? update(parent.id, current => setDone(current, current.id === id ? null : id, true)) : Promise.resolve(true);
    },
    snooze(task) { localStorage.setItem(SNOOZED, JSON.stringify({ ...snoozed(), [reminderKey(task)]: Date.now() + SNOOZE_MS })); },
    setReminders(settings) {
      const ok = settings && typeof settings.on === "boolean" && Number.isFinite(settings.lead) && /^\d{2}:\d{2}$/.test(settings.time);
      remindSettings = ok ? settings : { on: true, lead: 15, time: "09:00" };
      checkReminders();
    },
    async flush() {
      await operations;
      const form = $("todoList").querySelector("form[data-task-editor], .tinline");
      return (!form || await form.commit()) && await saveNewTask();
    },
  };
})();
