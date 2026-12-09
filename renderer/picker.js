// zh-TW fork: one screen's colour-picking window (src/screen-picker.js). Shows the still capture of this screen
// with a magnifier and the colour under the pointer; a click sends where it was, and main reads that pixel.
{ const l = window.picker.i18n(); if (l) window.I18N.setLang(l.lang, l.strings); window.I18N.translateDom(document); }

const $ = id => document.getElementById(id);
const shot = $("shot"), lens = $("lens"), zoom = $("zoom").getContext("2d", { willReadFrequently: true });
const full = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
let ready = false;

window.picker.image().then(url => {
  if (!url) return window.picker.cancel();
  shot.onload = () => {
    full.canvas.width = shot.naturalWidth; full.canvas.height = shot.naturalHeight;
    full.drawImage(shot, 0, 0);
    ready = true;
    // decoded, so it paints at once when main shows the window (rAF doesn't run while it is hidden)
    shot.decode().catch(() => {}).then(() => window.picker.shown());
  };
  shot.onerror = () => window.picker.cancel();
  shot.src = url;
});

// the same mapping as src/screen-picker.js pointToPixel, so the preview shows the pixel a click takes
const pixel = (x, y) => ({
  px: Math.min(full.canvas.width - 1, Math.max(0, Math.floor(x * full.canvas.width / innerWidth))),
  py: Math.min(full.canvas.height - 1, Math.max(0, Math.floor(y * full.canvas.height / innerHeight))),
});
addEventListener("mousemove", e => {
  if (!ready) return;
  const { px, py } = pixel(e.clientX, e.clientY);
  zoom.imageSmoothingEnabled = false;
  zoom.fillStyle = "#000"; zoom.fillRect(0, 0, 11, 11);
  zoom.drawImage(full.canvas, px - 5, py - 5, 11, 11, 0, 0, 11, 11);
  const [r, g, b] = full.getImageData(px, py, 1, 1).data;
  const hex = "#" + [r, g, b].map(n => n.toString(16).padStart(2, "0")).join("");
  $("hex").textContent = hex; $("chip").style.background = hex;
  // beside the pointer, flipped near the right or bottom edge
  lens.style.display = "flex";
  const w = lens.offsetWidth, h = lens.offsetHeight;
  const left = e.clientX + 24 + w > innerWidth ? e.clientX - 24 - w : e.clientX + 24;
  const top = e.clientY + 24 + h > innerHeight ? e.clientY - 24 - h : e.clientY + 24;
  lens.style.translate = `${left}px ${top}px`;
});
addEventListener("mouseleave", () => { lens.style.display = "none"; });
addEventListener("click", e => { if (e.button === 0) window.picker.pick(e.clientX, e.clientY); });
addEventListener("contextmenu", e => { e.preventDefault(); window.picker.cancel(); });
addEventListener("keydown", e => { if (e.key === "Escape") window.picker.cancel(); });
