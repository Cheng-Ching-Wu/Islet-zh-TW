// Scrolling over the clock sets a timer (zh-TW fork): each notch changes the minutes, and a second
// after the last one the timer starts. Down to 0 cancels a running timer.
(function (root) {
  const MAX = 180, NOTCH = 40, WAIT_MS = 1000; // NOTCH: pixels per step, so a touchpad's many small moves don't race
  // 1-minute steps up to 10, 5 up to an hour, then 15
  function step(min, up) {
    const size = up ? (min < 10 ? 1 : min < 60 ? 5 : 15) : (min <= 10 ? 1 : min <= 60 ? 5 : 15);
    return up ? Math.min(MAX, (Math.floor(min / size) + 1) * size) : Math.max(0, (Math.ceil(min / size) - 1) * size);
  }
  // remaining(): minutes left on the running timer, 0 for none; blocked(): a Pomodoro runs, leave it alone;
  // show(min or null): draw what is being picked; start(min)
  function create({ remaining, blocked, show, start, setTimer = setTimeout, clearTimer = clearTimeout }) {
    let from = 0, picked = null, moved = 0, timer;
    function finish() {
      const min = picked;
      picked = null; moved = 0;
      show(null);
      if (min !== from && !blocked()) start(min);
    }
    return function wheel(deltaY) {
      if (!deltaY || blocked()) return;
      if (Math.sign(moved) !== Math.sign(deltaY)) moved = 0;
      moved += deltaY;
      if (Math.abs(moved) >= NOTCH) {
        if (picked === null) picked = from = remaining();
        picked = step(picked, moved < 0);
        moved = 0;
        show(picked);
      }
      if (picked === null) return;
      clearTimer(timer);
      timer = setTimer(finish, WAIT_MS);
    };
  }
  const api = { step, create };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TimerWheel = api;
})(globalThis);
