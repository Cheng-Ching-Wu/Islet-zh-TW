const THRESHOLD = 8;
const GAP = 8;
const DIRECTIONS = ["move", "n", "ne", "e", "se", "s", "sw", "w", "nw"];

function axis(start, size, delta, direction, leading, trailing, min, max) {
  if (direction === "move") return [start + delta, start + size + delta];
  if (direction.includes(leading)) return [Math.max(start + size - max, Math.min(start + size - min, start + delta)), start + size];
  if (direction.includes(trailing)) return [start, Math.min(start + max, Math.max(start + min, start + size + delta))];
  return [start, start + size];
}

function snapAxis(pair, direction, leading, trailing, settings) {
  const { position, dimension, crossPosition, crossDimension, cross, work, others, min, max } = settings;
  const first = [work[position]], last = [work[position] + work[dimension]];
  for (const peer of others) {
    const a = peer[crossPosition], b = a + peer[crossDimension];
    if (b < cross[0] - THRESHOLD || a > cross[1] + THRESHOLD) continue;
    const edge = peer[position], end = edge + peer[dimension];
    first.push(edge, end + GAP);
    last.push(end, edge - GAP);
  }
  const moving = direction === "move";
  let best = { offset: Infinity, edge: 0 };
  for (const [index, targets, allowed] of [[0, first, moving || direction.includes(leading)], [1, last, moving || direction.includes(trailing)]]) {
    if (!allowed) continue;
    for (const target of targets) {
      const offset = target - pair[index];
      const size = index === 0 ? pair[1] - target : target - pair[0];
      if (Math.abs(offset) <= THRESHOLD && Math.abs(offset) < Math.abs(best.offset) && (moving || (size >= min && size <= max))) {
        best = { offset, edge: index };
      }
    }
  }
  if (!Number.isFinite(best.offset)) return pair;
  return pair.map((value, index) => moving || best.edge === index ? value + best.offset : value);
}

function arrangeBounds(start, delta, direction, { work, others = [], min = { width: 180, height: 96 }, max = 1200, snap = true } = {}) {
  let x = axis(start.x, start.width, delta.x, direction, "w", "e", min.width, max);
  let y = axis(start.y, start.height, delta.y, direction, "n", "s", min.height, max);
  if (snap && work) {
    const xs = snapAxis(x, direction, "w", "e", {
      position: "x", dimension: "width", crossPosition: "y", crossDimension: "height", cross: y, work, others, min: min.width, max,
    });
    y = snapAxis(y, direction, "n", "s", {
      position: "y", dimension: "height", crossPosition: "x", crossDimension: "width", cross: x, work, others, min: min.height, max,
    });
    x = xs;
  }
  return { x: x[0], y: y[0], width: x[1] - x[0], height: y[1] - y[0] };
}

module.exports = { DIRECTIONS, arrangeBounds };
