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

  // doneAt: when the task was checked off; an already-done task keeps its time, reopening clears it
  const mark = (item, done, now) => ({ ...item, done, doneAt: done ? (item.done && item.doneAt) || now : null });
  function setDone(task, childId, done, now = Date.now()) {
    const children = task.children || [];
    if (!childId) return { ...mark(task, done, now), children: done ? children.map(child => mark(child, true, now)) : children };
    if (!children.some(child => child.id === childId)) return task;
    return { ...mark(task, done && task.done, now), children: children.map(child => child.id === childId ? mark(child, done, now) : child) };
  }

  // Reminders (settings): a deadline with a time `lead` minutes before it, a date-only one at `time` that day.
  // One per task and deadline (key). A deadline more than a day past gets none, so an old list stays quiet.
  const LATE_MS = 24 * 3600000, REMIND = { lead: 15, time: "09:00" };
  const at = (due, hours, minutes, days = 0) => {
    const [y, m, d] = due.date.split("-").map(Number);
    return new Date(y, m - 1, d + days, hours, minutes).getTime();
  };
  const dueEnd = due => due.time ? at(due, ...due.time.split(":").map(Number)) : at(due, 0, 0, 1);
  const reminderAt = (due, { lead, time } = REMIND) => due.time ? dueEnd(due) - lead * 60000 : at(due, ...time.split(":").map(Number));
  const reminderKey = task => `${task.id}|${task.due.date}|${task.due.time}`;
  function dueReminders(list, now, sent, settings = REMIND) {
    const out = [];
    const visit = task => {
      if (task.done || !task.due || sent.has(reminderKey(task))) return;
      if (now >= reminderAt(task.due, settings) && now < dueEnd(task.due) + LATE_MS) out.push(task);
    };
    for (const task of list) { visit(task); (task.children || []).forEach(visit); }
    return out;
  }

  // Snoozed reminders: { reminderKey: when to show it again }. `due` are the tasks to show now, `keep` what still waits.
  // A task finished, deleted or given another deadline meanwhile drops out
  function dueSnoozes(list, now, snoozed) {
    const due = [], keep = {};
    for (const task of list.flatMap(parent => [parent, ...(parent.children || [])])) {
      const until = !task.done && task.due ? snoozed[reminderKey(task)] : undefined;
      if (!Number.isFinite(until)) continue;
      if (now >= until) due.push(task); else keep[reminderKey(task)] = until;
    }
    return { due, keep };
  }

  // ---- quick add: a date and/or time written in the task becomes its deadline and leaves the text ----
  // "繳電費 明天 15:00", "明天下午三點開會", "週五交報告", "12/24 聚餐", "call mom tomorrow 3pm".
  // A bare "3點" counts only with 上午/下午/... before it or nothing after it, so "買3點心" stays text.
  const CN = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
  const num = s => /^\d+$/.test(s) ? Number(s) : CN[s];
  const WEEK = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  const EN_WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const RELATIVE = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 後天: 2, 后天: 2, 大後天: 3, 大后天: 3, today: 0, tomorrow: 1, tmr: 1 };
  const CN_HOUR = "\\d{1,2}|十[一二]?|[一二兩两三四五六七八九十]";
  const PERIOD = "上午|早上|早|中午|下午|晚上|晚|凌晨|半夜";
  const ymd = d => `${String(d.getFullYear()).padStart(4, "0")}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (now, n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  function hour24(h, period) {
    if (/下午|晚/.test(period || "") && h < 12) return h + 12;
    if (period === "中午" && h < 11) return h + 12;
    if (/上午|早|凌晨|半夜/.test(period || "") && h === 12) return 0;
    return h;
  }
  // month/day without a year: this year, or next year once that day has passed
  function monthDay(now, m, d) {
    const today = ymd(now);
    for (const y of [now.getFullYear(), now.getFullYear() + 1]) {
      const date = `${y}-${pad(m)}-${pad(d)}`;
      if (deadline({ date }) && date >= today) return date;
    }
    return null;
  }
  // weeks start on Monday. weeks 0: this week's day, or next week's once it has passed (today counts);
  // 1 (下週 / next): the day in next week; 2 (下下週): the week after
  function weekday(now, day, weeks) {
    const want = (day + 6) % 7, today = (now.getDay() + 6) % 7;
    return ymd(addDays(now, want - today + 7 * (weeks || (want < today ? 1 : 0))));
  }
  const DATES = [
    [/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/, (m) => `${m[1]}-${pad(m[2])}-${pad(m[3])}`],
    [/(\d{1,2})月(\d{1,2})[日號号]?/, (m, now) => monthDay(now, +m[1], +m[2])],
    [/(?<![\d/:])(\d{1,2})\/(\d{1,2})(?![\d/])/, (m, now) => monthDay(now, +m[1], +m[2])],
    [/大後天|大后天|後天|后天|明天|明日|今天|今日/, (m, now) => ymd(addDays(now, RELATIVE[m[0]]))],
    [/\b(today|tomorrow|tmr)\b/i, (m, now) => ymd(addDays(now, RELATIVE[m[1].toLowerCase()]))],
    [/(下下|下)?(?:週|周|星期|禮拜|礼拜)([一二三四五六日天])/, (m, now) => weekday(now, WEEK[m[2]], m[1] === "下下" ? 2 : m[1] ? 1 : 0)],
    [/\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i, (m, now) => weekday(now, EN_WEEK.indexOf(m[2].toLowerCase()), m[1] ? 1 : 0)],
  ];
  const TIMES = [
    [new RegExp(`(${PERIOD})?\\s*(?<!\\d)([01]?\\d|2[0-3])[:：]([0-5]\\d)(?!\\d)`), m => [hour24(+m[2], m[1]), +m[3]]],
    [new RegExp(`(${PERIOD})\\s*(${CN_HOUR})\\s*[點点]\\s*(?:(半)|(\\d{1,2})\\s*分?)?`), m => [hour24(num(m[2]), m[1]), m[3] ? 30 : +(m[4] || 0)]],
    [new RegExp(`(?<![\\d一二兩两三四五六七八九十])(${CN_HOUR})\\s*[點点]\\s*(?:(半)|(\\d{1,2})\\s*分?)?(?=$|\\s|[，,。])`), m => [num(m[1]), m[2] ? 30 : +(m[3] || 0)]],
    [/\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/i, m => [(+m[1] % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0), +(m[2] || 0)]],
  ];
  function parseQuickAdd(input, now = new Date()) {
    let text = String(input);
    let date = "", time = "";
    for (const [re, toDate] of DATES) {
      const m = text.match(re), value = m && toDate(m, now);
      if (value && deadline({ date: value })) { date = value; text = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length); break; }
    }
    for (const [re, toTime] of TIMES) {
      const m = text.match(re);
      if (!m) continue;
      const [h, min] = toTime(m);
      if (!(h >= 0 && h <= 23 && min >= 0 && min <= 59)) continue;
      time = `${pad(h)}:${pad(min)}`;
      text = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length);
      break;
    }
    text = text.replace(/\s+/g, " ").replace(/^[\s,，、:：-]+|[\s,，、:：-]+$/g, "");
    if ((!date && !time) || !text) return { text: String(input).trim(), due: null };
    // a time alone: today, or tomorrow once it has passed
    if (!date) date = ymd(addDays(now, time > `${pad(now.getHours())}:${pad(now.getMinutes())}` ? 0 : 1));
    return { text, due: deadline({ date, time }) };
  }

  const api = { deadline, deadlineState, setDone, reminderAt, reminderKey, dueReminders, dueSnoozes, parseQuickAdd };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TodoModel = api;
})(globalThis);
