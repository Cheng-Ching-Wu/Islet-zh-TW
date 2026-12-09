(() => {
  const { tr, locale } = window.I18N;
  const { deadline, deadlineState, setDone } = window.TodoModel;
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
  function save(change) {
    return queue(async () => {
      const result = await window.bridge.todosSave(change(tasks));
      showError(result.ok ? "" : result.error);
      if (!result.ok) return false;
      tasks = result.value;
      draw();
      return true;
    });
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
    if (editor) $("todoList").querySelector("[data-task-editor] input, [data-task-editor] button")?.focus();
  }
  function closeEditor() {
    editor = null;
    draw();
  }
  function detailForm(parent, task) {
    const activeEditor = editor;
    const form = node("form", { className: "todo-editor" });
    form.dataset.taskEditor = "";
    const cancel = button(tr("Cancel"));
    cancel.onclick = closeEditor;
    const submit = node("button", { type: "submit", className: "link", textContent: tr("Save") });
    if (editor.mode === "text" || editor.mode === "child") {
      const adding = editor.mode === "child";
      const name = adding ? tr("New subtask") : tr("Edit task");
      const input = node("input", { type: "text", maxLength: 200, required: true, autocomplete: "off", value: adding ? "" : task.text, placeholder: name });
      input.setAttribute("aria-label", name);
      if (adding) submit.textContent = tr("Add");
      form.append(input, submit, cancel);
      form.commit = async () => {
        const text = input.value.trim();
        if (!text || (!adding && text === task.text)) return true;
        const result = adding ? await update(parent.id, current => ({
          ...current, done: false, collapsed: false, children: [...(current.children || []), newTask(text)],
        })) : await updateTask(parent, task, current => ({ ...current, text }));
        if (result && editor === activeEditor) {
          closeEditor();
          $("todoList").querySelector(`[data-key="${key(parent, task)}"] .tmenu`)?.focus();
        }
        return result;
      };
    } else {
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

  function refreshDeadlines() {
    const now = new Date();
    for (const badge of $("todoList").querySelectorAll(".tdue")) {
      const { date, time, done } = badge.dataset;
      const state = done === "true" ? "upcoming" : deadlineState({ date, time }, now);
      const day = new Date(date + "T00:00:00Z").toLocaleDateString(locale(), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
      const value = time ? `${day} ${time}` : day;
      badge.dataset.state = state;
      badge.title = value;
      badge.textContent = state === "overdue" ? tr("Overdue · {date}", { date: value })
        : state === "today" ? (time ? tr("Due today · {time}", { time }) : tr("Due today")) : value;
    }
  }
  function item(parent, task) {
    const top = parent === task, children = task.children || [];
    const li = node("li", { className: "todo-group" });
    li.dataset.key = key(parent, task);
    const row = node("div", { className: task.done ? "todo done" : "todo", draggable: top && !task.done });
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
    label.append(text);
    if (task.due) {
      const badge = button("", tr("Set deadline"), "tdue");
      Object.assign(badge.dataset, task.due, { done: task.done });
      badge.onclick = () => toggleEditor(parent, task, "date");
      label.append(badge);
    }
    const menu = button("⋯", tr("Task options"), "tmenu");
    menu.setAttribute("aria-expanded", editor?.target === li.dataset.key);
    menu.onclick = () => toggleEditor(parent, task, "menu");
    const remove = button("×", tr("Remove {name}", { name: task.text }), "lx");
    remove.onclick = () => top ? save(list => list.filter(candidate => candidate.id !== task.id))
      : update(parent.id, current => ({ ...current, children: current.children.filter(child => child.id !== task.id) }));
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
    row.append(menu, remove);
    if (top && !task.done) wireDrag(row, task.id);
    li.append(row);
    if (editor?.target === li.dataset.key) li.append(editor.mode === "menu" ? menus(parent, task) : detailForm(parent, task));
    if (children.length && !task.collapsed) {
      const list = node("ul", { className: "tchildren" });
      list.append(...children.map(child => item(parent, child)));
      li.append(list);
    }
    return li;
  }
  function wireDrag(row, target) {
    row.ondragstart = event => {
      dragging = target;
      event.dataTransfer.effectAllowed = "move";
      row.classList.add("dragging");
    };
    row.ondragend = () => { dragging = null; row.classList.remove("dragging"); };
    row.ondragover = event => {
      if (dragging && dragging !== target) { event.preventDefault(); row.classList.add("over"); }
    };
    row.ondragleave = () => row.classList.remove("over");
    row.ondrop = event => {
      event.preventDefault();
      row.classList.remove("over");
      const source = dragging;
      if (!source || source === target) return;
      save(list => {
        const from = list.findIndex(task => task.id === source), to = list.findIndex(task => task.id === target);
        if (from < 0 || to < 0) return list;
        const next = [...list];
        next.splice(to, 0, next.splice(from, 1)[0]);
        return next;
      });
    };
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
    const items = shown.map(task => item(task, task));
    if (!shown.length) {
      const empty = tab === "done" ? "No completed tasks yet." : tasks.length ? "All done" : "Nothing to do. Add a task above.";
      items.push(node("li", { className: "tempty", textContent: tr(empty) }));
    }
    $("todoList").replaceChildren(...items);
    refreshDeadlines();
  }
  async function saveNewTask() {
    const input = $("todoText"), value = input.value, text = value.trim();
    if (!text) return true;
    const saved = await save(list => [...list, newTask(text)]);
    if (saved && input.value === value) input.value = "";
    return saved;
  }
  $("todoAdd").onsubmit = event => { event.preventDefault(); saveNewTask(); };
  $("todoText").onkeydown = event => {
    if (event.key === "Escape" && $("todoText").value) { event.stopPropagation(); $("todoText").value = ""; }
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
  $("todoClearDone").onclick =() => save(list => list.filter(task => !task.done));
  setInterval(refreshDeadlines, 30000);
  window.TodoPanel = {
    open: load, localize: draw,
    async flush() {
      await operations;
      const form = $("todoList").querySelector("form[data-task-editor]");
      return (!form || await form.commit()) && await saveNewTask();
    },
  };
})();
