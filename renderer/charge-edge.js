// Charging edge, "Electron stream" style (zh-TW fork): while plugged in, one electron with a fading
// tail runs around the notch outline for a few seconds, then only a steady green rail is left.
// "flow" is the same electron, kept running for as long as the charger is in.
// The other styles ("glow", the default, and "off") are plain CSS in notch.css / charge-edge.css.
//
// SVG has no gradient along a path, so the tail is LAYERS overlapping dashes: each one starts a
// little further forward and they all end at the head, so the stacked opacity rises smoothly.
// Dash units are a share of the outline (pathLength 100), so the tail looks the same on the
// pill and on the open notch.
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const LAYERS = 12, TAIL = 14, HEAD = 0.4, LAP_S = 2.6, RUN_MS = 8000, FADE_MS = 1200, INSET = 2;

  // [stroke width, dash pattern] for each tail layer, faint end first. The leading 0 is an empty
  // dash; the tail uses butt caps, so it draws nothing.
  function layers() {
    return Array.from({ length: LAYERS }, (_, i) => {
      const start = +(i * TAIL / LAYERS).toFixed(3), len = +(TAIL - start).toFixed(3);
      return [+(1.8 + i * 0.15).toFixed(2), `0 ${start} ${len} ${+(100 - TAIL).toFixed(3)}`];
    });
  }

  const STYLES = ["glow", "stream", "flow", "off"], streams = s => s === "stream" || s === "flow";
  let notch = null, svg = null, style = "glow", charging = false, runTimer = 0, stopTimer = 0;

  function outline(cls, css) {
    const r = document.createElementNS(NS, "path");
    r.setAttribute("class", cls);
    r.setAttribute("pathLength", "100");
    if (css) r.setAttribute("style", css);
    return r;
  }

  function build() {
    svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "ce");
    svg.setAttribute("aria-hidden", "true");
    const run = document.createElementNS(NS, "g");
    run.setAttribute("class", "ce-run");
    for (const [width, dash] of layers()) run.append(outline("ce-tail", `stroke-width:${width}px;stroke-dasharray:${dash}`));
    // the head is a dash from the start (with a round cap an empty leading dash would draw a dot);
    // a negative delay moves it forward to the front of the tail
    run.append(outline("ce-head", `stroke-dasharray:${HEAD} ${100 - HEAD};animation-delay:${(-(TAIL - HEAD) / 100 * LAP_S).toFixed(3)}s`));
    svg.append(outline("ce-rail"), run);
    notch.append(svg);
  }

  // the notch outline, INSET inside its edge, clockwise from the top-left corner. Top and bottom
  // corners can differ (the notch shapes round only the bottom ones on some sizes).
  function outlinePath(w, h, top, bottom) {
    const x0 = INSET, y0 = INSET, x1 = w - INSET, y1 = h - INSET, half = Math.max(0, Math.min(x1 - x0, y1 - y0) / 2);
    const t = Math.min(Math.max(0, top - INSET), half), b = Math.min(Math.max(0, bottom - INSET), half), n = v => +v.toFixed(2);
    return `M${n(x0 + t)} ${y0}H${n(x1 - t)}A${n(t)} ${n(t)} 0 0 1 ${x1} ${n(y0 + t)}V${n(y1 - b)}A${n(b)} ${n(b)} 0 0 1 ${n(x1 - b)} ${y1}`
      + `H${n(x0 + b)}A${n(b)} ${n(b)} 0 0 1 ${x0} ${n(y1 - b)}V${n(y0 + t)}A${n(t)} ${n(t)} 0 0 1 ${n(x0 + t)} ${y0}Z`;
  }

  // keep the outline on the notch's edge while it changes size and shape
  function fit() {
    if (!svg || !streams(style)) return;
    const w = notch.clientWidth, h = notch.clientHeight;
    if (!w || !h) return;
    const cs = getComputedStyle(notch);
    const d = outlinePath(w, h, parseFloat(cs.borderTopLeftRadius) || 0, parseFloat(cs.borderBottomLeftRadius) || 0);
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    for (const p of svg.querySelectorAll("path")) p.setAttribute("d", d);
  }

  function stop() {
    clearTimeout(runTimer); clearTimeout(stopTimer);
    svg?.classList.remove("go", "settled");
  }

  // plugged in: run the electron. "stream" fades it out after a while and stops the animation so
  // nothing redraws while plugged in; "flow" keeps it going until the charger comes out.
  function start() {
    stop();
    if (!svg || !streams(style) || !charging) return;
    fit();
    void svg.getBoundingClientRect(); // restart the CSS animation from the top
    svg.classList.add("go");
    if (style === "flow") return;
    runTimer = setTimeout(() => {
      svg.classList.add("settled");
      stopTimer = setTimeout(() => svg.classList.remove("go"), FADE_MS);
    }, RUN_MS);
  }

  function watch() {
    if (notch) return;
    notch = document.getElementById("notch");
    if (!notch) return;
    build();
    charging = notch.classList.contains("charging");
    new MutationObserver(() => {
      const now = notch.classList.contains("charging");
      if (now === charging) return;
      charging = now;
      if (charging) start(); else stop();
    }).observe(notch, { attributes: true, attributeFilter: ["class"] });
    if (typeof ResizeObserver === "function") new ResizeObserver(fit).observe(notch);
  }

  // style comes with the theme: "glow" (default), "stream", "flow" or "off"
  function set(next) {
    next = STYLES.includes(next) ? next : "glow";
    watch();
    if (!notch) return;
    const was = style;
    style = next;
    notch.dataset.chargeEdge = style;
    if (!streams(style)) stop();
    else if (was !== style) start(); // switched on while plugged in: show it now
  }

  window.ChargeEdge = { set, layers, outlinePath, STYLES, LAYERS, TAIL };
})();
