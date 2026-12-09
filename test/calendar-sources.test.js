const test = require("node:test");
const assert = require("node:assert/strict");
const { fromConfig, sourceList } = require("../src/calendar-sources");
const { pollSources } = require("../src/calendar");

const source = (name, url, enabled = true) => ({ name, url, enabled });
const tick = () => new Promise(resolve => setImmediate(resolve));
function feed(title, minutes) {
  const start = new Date(Date.now() + minutes * 60000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  return {
    ok: true,
    text: async () => `BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:${start}\nSUMMARY:${title}\nLOCATION:https://meet.google.com/abc-defg-hij\nEND:VEVENT\nEND:VCALENDAR`,
  };
}

test("the old calendar URL is carried into the new list and an explicitly empty list takes precedence", () => {
  const calendarIcsUrl = "webcal://calendar.test/legacy?private=1";
  assert.deepEqual(fromConfig({ calendarIcsUrl }), [source("", "https://calendar.test/legacy?private=1")]);
  assert.deepEqual(fromConfig({ calendarIcsUrl, calendarSources: [] }), []);
  assert.equal(sourceList([source("A", "webcal://calendar.test/feed"), source("B", "https://calendar.test/feed")]), null);
  assert.equal(sourceList([source("A", "file:///example.ics")]), null);
});

test("the earliest of the available feeds wins and a broken feed never removes it", async t => {
  const fetch = global.fetch, calls = [];
  t.after(() => { global.fetch = fetch; pollSources([], () => {}); });
  global.fetch = async url => {
    calls.push(url);
    if (url.includes("/broken")) throw new Error(url);
    return url.includes("/early") ? feed("Early", 15) : feed("Late", 90);
  };
  let latest;
  pollSources([
    source("Late", "https://calendar.test/later"),
    source("Early", "https://calendar.test/early"),
    source("Unavailable", "https://calendar.test/broken?private=1"),
    source("Off", "https://calendar.test/disabled", false),
  ], state => { latest = state; });
  await tick();
  assert.equal(calls.length, 3);
  assert.equal(latest.event.title, "Early");
  assert.equal(latest.event.link, "https://meet.google.com/abc-defg-hij");
  assert.deepEqual(latest.statuses[2], { state: "error" });
  assert.deepEqual(latest.statuses[3], { state: "disabled" });
  assert.doesNotMatch(JSON.stringify(latest), /private=1/);
});

test("an older request cannot publish after the configured sources are replaced", async t => {
  const fetch = global.fetch;
  t.after(() => { global.fetch = fetch; pollSources([], () => {}); });
  let finish, signal;
  global.fetch = (_, options) => { signal = options.signal; return new Promise(resolve => { finish = resolve; }); };
  const old = [], current = [];
  pollSources([source("Old", "https://calendar.test/old")], state => old.push(state));
  pollSources([], state => current.push(state));
  assert.equal(signal.aborted, true);
  finish(feed("Old", 5));
  await tick();
  assert.equal(old.length, 1);
  assert.deepEqual(current, [{ event: null, statuses: [] }]);
});
