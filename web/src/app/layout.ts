// How nodes and labels are placed. Pure functions, usable for any topology.

export type XY = [number, number];
export type Box = { x: number; y: number; w: number; h: number };
export type Link = [number, number];

/// Pulls in nodes far away from the rest, like the inset islands on a map: an empty band
/// wider than the span of the middle 80% of nodes shrinks to half that span.
/// Other layouts stay as they are.
export function closeGaps(xy: XY[]): XY[] {
  const axis = (values: number[]) => {
    const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
    const cut = Math.ceil(values.length / 10);
    const core = values[order[order.length - 1 - cut]] - values[order[cut]];
    if (!(core > 0)) return values;
    const out = [...values];
    let shift = 0;
    for (let k = 1; k < order.length; k++) {
      const gap = values[order[k]] - values[order[k - 1]];
      if (gap > core) shift += gap - core / 2;
      out[order[k]] = values[order[k]] - shift;
    }
    return out;
  };
  const [xs, ys] = [axis(xy.map((p) => p[0])), axis(xy.map((p) => p[1]))];
  return xs.map((x, i) => [x, ys[i]]);
}

/// Scales into `box`, centred, with the aspect kept.
export function fit(xy: XY[], box: Box): XY[] {
  const xs = xy.map((p) => p[0]);
  const ys = xy.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min(box.w / (x1 - x0 || 1), box.h / (y1 - y0 || 1));
  return xy.map(([x, y]) => [
    box.x + box.w / 2 + (x - (x0 + x1) / 2) * k,
    box.y + box.h / 2 + (y - (y0 + y1) / 2) * k,
  ]);
}

/// Pushes apart nodes closer than `gap`.
export function spread(xy: XY[], gap: number): XY[] {
  const out = xy.map((p): XY => [...p]);
  for (let round = 0, moved = true; moved && round < 300; round++) {
    moved = false;
    for (let i = 0; i < out.length; i++)
      for (let j = 0; j < i; j++) {
        let [dx, dy] = [out[i][0] - out[j][0], out[i][1] - out[j][1]];
        let d = Math.hypot(dx, dy);
        if (d >= gap - 0.1) continue;
        if (d < 0.01) [dx, dy, d] = [1, 0, 1];
        const push = (gap - Math.min(d, gap)) / 2 / d + 0.001;
        out[i] = [out[i][0] + dx * push, out[i][1] + dy * push];
        out[j] = [out[j][0] - dx * push, out[j][1] - dy * push];
        moved = true;
      }
  }
  return out;
}

function crosses([ax, ay]: XY, [bx, by]: XY, r: Box) {
  let [t0, t1] = [0, 1];
  for (const [p, q] of [
    [ax - bx, ax - r.x],
    [bx - ax, r.x + r.w - ax],
    [ay - by, ay - r.y],
    [by - ay, r.y + r.h - ay],
  ]) {
    if (p === 0 && q < 0) return false;
    if (p < 0) t0 = Math.max(t0, q / p);
    if (p > 0) t1 = Math.min(t1, q / p);
  }
  return t0 <= t1;
}

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/// The side of its station each label goes to, as its centre relative to the node;
/// null where it would cover a node or another label.
export function placeLabels(xy: XY[], links: Link[], widths: number[], radius: number, height: number): (XY | null)[] {
  const sides: XY[] = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 1], [-1, -1], [-1, 1]];
  const offset = (i: number, [sx, sy]: XY): XY => {
    const near = sx && sy ? radius * 0.7 + 1 : radius + 5;
    return [sx * (near + widths[i] / 2), sy * (near + height / 2)];
  };
  const rect = (i: number, o: XY): Box => ({ x: xy[i][0] + o[0] - widths[i] / 2, y: xy[i][1] + o[1] - height / 2, w: widths[i], h: height });
  const placed: (Box | null)[] = xy.map(() => null);
  const out: (XY | null)[] = xy.map(() => null);
  const degree = xy.map((_, i) => links.filter((l) => l.includes(i)).length);
  const order = xy.map((_, i) => i).sort((a, b) => degree[b] - degree[a]);
  // The second pass lets early labels react to later ones
  for (let pass = 0; pass < 2; pass++)
    for (const i of order) {
      placed[i] = null;
      let best = Infinity;
      out[i] = null;
      sides.forEach((side, rank) => {
        const o = offset(i, side);
        const r = rect(i, o);
        const node = (p: XY): Box => ({ x: p[0] - radius, y: p[1] - radius, w: 2 * radius, h: 2 * radius });
        if (xy.some((p, j) => j !== i && overlap(r, node(p)))) return;
        if (placed.some((p) => p && overlap(r, p))) return;
        const cost = links.filter(([a, b]) => crosses(xy[a], xy[b], r)).length + rank / 100;
        if (cost < best) [best, out[i], placed[i]] = [cost, o, r];
      });
    }
  return out;
}
