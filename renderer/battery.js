// Laptop battery warnings (#369): warn at 20%, 10% and 5%, each once per discharge.
// Going back above RESET (the same 25% as before) arms them again.
// Shared by the notch and the tests, like pet.js.
(() => {
  const STEPS = [20, 10, 5];
  const RESET = 25;

  // level 0..1 from navigator.getBattery(); warned is a Set the caller keeps between calls.
  // Returns the steps reached now that haven't warned yet (usually none or one).
  function lowBatterySteps(level, charging, warned) {
    const pct = Math.round(level * 100);
    if (pct > RESET) { warned.clear(); return []; }
    if (charging) return [];
    const due = STEPS.filter(s => pct <= s && !warned.has(s));
    for (const s of due) warned.add(s);
    return due;
  }

  // Windows' estimate in seconds; Infinity or 0 until it has one
  function timeLeft(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "";
    const m = Math.round(seconds / 60);
    if (m < 1) return "";
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  }

  function warningText(level, seconds) {
    const left = timeLeft(seconds);
    return { title: "Battery low", body: `${Math.round(level * 100)}% left${left ? `, about ${left}` : ""}. Plug in soon.` };
  }

  const api = { STEPS, RESET, lowBatterySteps, timeLeft, warningText };
  if (typeof module !== "undefined") module.exports = api;
  else window.LowBattery = api;
})();
