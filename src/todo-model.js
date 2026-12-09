// Date-only deadlines follow the local calendar day. A time is optional.
(function (root) {
  function deadline(value) {
    const date = value?.date;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) return null;
    const parsed = new Date(date + "T00:00:00Z");
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
    const time = typeof value.time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.time) ? value.time : "";
    return { date, time };
  }

  const pad = value => String(value).padStart(2, "0");
  function deadlineState(value, now = new Date()) {
    const today = `${String(now.getFullYear()).padStart(4, "0")}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    if (value.date < today || (value.date === today && value.time && value.time < `${pad(now.getHours())}:${pad(now.getMinutes())}`)) return "overdue";
    return value.date === today ? "today" : "upcoming";
  }

  function setDone(task, childId, done) {
    const children = task.children || [];
    if (!childId) return { ...task, done, children: done ? children.map(child => ({ ...child, done: true })) : children };
    if (!children.some(child => child.id === childId)) return task;
    return { ...task, done: done && task.done, children: children.map(child => child.id === childId ? { ...child, done } : child) };
  }

  const api = { deadline, deadlineState, setDone };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TodoModel = api;
})(globalThis);
