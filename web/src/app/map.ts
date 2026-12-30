// The map of one topology: its stations and links, zoom and pan, and nodes that can be moved.
// Node positions are in map units; the view scales the distances, not the strokes or the text.
import { svg } from "./dom";
import { fit, placeLabels, spread, type Box, type XY } from "./layout";
import * as settings from "./settings";
import { numbers, type Topology } from "./topologies";

export type MapHost = {
  /// What the panels around the map take of the window
  room(): { left: number };
  /// Place names where they are known, not numbers
  names(): boolean;
  /// The user has moved a node.
  moved(): void;
};

type View = { k: number; x: number; y: number };
type Drawn = { t: Topology; nodes: SVGGElement[]; labels: SVGTextElement[]; links: SVGGElement[]; layer: SVGGElement };

const ZOOM = { min: 0.5, max: 8 };
/// Room for the sign that hangs from the top
const TOP = 108;
const BOTTOM = 64;

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const ruler = document.createElement("canvas").getContext("2d")!;

const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(Math.max(k, 0), 1);
const mix = (a: XY, b: XY, k: number): XY => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
/// 0 for a small topology, 1 for a big one, whose stations and names are smaller
const size = (t: Topology) => (t.nodes - 10) / 40;

export function createMap(stage: SVGSVGElement, host: MapHost) {
  let view: View = { k: 1, x: 0, y: 0 };
  let at: XY[] = [];
  let drawn: Drawn;
  /// The node being dragged
  let held: number | undefined;
  let frame = 0;
  let settling = 0;

  const named = (t: Topology) => host.names() && t.places !== undefined;
  const radius = (t: Topology) => (named(t) ? lerp(9, 7, size(t)) : lerp(17, 11.5, size(t)));
  const linkWidth = (t: Topology) => lerp(8, 3.6, (t.edges - 14) / 70);
  const toScreen = ([x, y]: XY): XY => [x * view.k + view.x, y * view.k + view.y];

  // ---- Where the nodes go; those the user moved stay where they were put ----

  function box(t: Topology): Box {
    const { left } = host.room();
    const width = innerWidth - left;
    // Place names need room beside the outermost stations
    const side = Math.min(t.places ? 136 : 80, width * 0.22);
    return { x: left + side, y: TOP, w: width - 2 * side, h: innerHeight - TOP - BOTTOM };
  }

  const saved = (t: Topology) => settings.moved(t.name, t.nodes);
  // Saved in units of the box, around its centre, so that they fit any window
  const unit = (b: Box) => Math.min(b.w, b.h);

  function layout(t: Topology): XY[] {
    const b = box(t);
    const moved = saved(t).get();
    if (moved) return moved.map(([x, y]) => [b.x + b.w / 2 + x * unit(b), b.y + b.h / 2 + y * unit(b)]);
    return spread(fit(t.xy, b), lerp(42, 31, size(t))); // The same with names or numbers
  }

  function save() {
    const b = box(drawn.t);
    saved(drawn.t).set(at.map(([x, y]) => [(x - b.x - b.w / 2) / unit(b), (y - b.y - b.h / 2) / unit(b)]));
  }

  // ---- Drawing ----

  function draw(t: Topology) {
    const r = radius(t);
    // Each link has a casing under it, so crossings read as one line passing over another
    const links = t.links.map(() => svg("g", { class: "edge" }, svg("line", { class: "casing" }), svg("line", { class: "line" })));
    const labels = (named(t) ? t.places! : numbers(t)).map((name) => {
      const text = svg("text", { "text-anchor": "middle", "dominant-baseline": "central" });
      text.textContent = name;
      return text;
    });
    const nodes = labels.map((label, i) => {
      const g = svg("g", { class: "node" }, svg("circle", { class: "dot", r }), label, svg("circle", { class: "hit", r: Math.max(r, 14) }));
      g.dataset.i = String(i);
      g.addEventListener("pointerenter", () => held === undefined && focus(i));
      g.addEventListener("pointerleave", () => held === undefined && focus());
      return g;
    });
    const layer = svg("g", {}, ...links);
    drawn = { t, nodes, labels, links, layer };
    stage.setAttribute("aria-label", t.name);
    stage.classList.toggle("named", named(t));
    stage.style.setProperty("--link", `${linkWidth(t)}px`);
    stage.style.setProperty("--id", `${lerp(15, 11, size(t))}px`);
    stage.replaceChildren(layer, svg("g", {}, ...nodes));
  }

  function paint() {
    const p = at.map(toScreen);
    drawn.nodes.forEach((n, i) => n.setAttribute("transform", `translate(${p[i][0].toFixed(2)} ${p[i][1].toFixed(2)})`));
    drawn.links.forEach((g, e) => {
      const [a, b] = drawn.t.links[e];
      for (const line of g.children) {
        line.setAttribute("x1", p[a][0].toFixed(2));
        line.setAttribute("y1", p[a][1].toFixed(2));
        line.setAttribute("x2", p[b][0].toFixed(2));
        line.setAttribute("y2", p[b][1].toFixed(2));
      }
    });
  }

  /// Place names choose their side again once a zoom or a move has settled.
  function settleLabels() {
    const { t, labels } = drawn;
    if (!named(t)) return;
    const px = lerp(15, 12.5, size(t));
    stage.style.setProperty("--city", `${px}px`);
    ruler.font = `650 ${px}px "Overpass Variable", sans-serif`;
    const widths = labels.map((l) => ruler.measureText(l.textContent!).width + 4);
    const spots = placeLabels(at.map(toScreen), t.links, widths, radius(t) + 2, px + 2);
    labels.forEach((label, i) => {
      const [x, y] = spots[i] ?? [0, -radius(t) - px / 2 - 5];
      label.classList.toggle("crowded", spots[i] === null);
      label.setAttribute("x", x.toFixed(1));
      label.setAttribute("y", y.toFixed(1));
    });
  }

  function settleSoon() {
    clearTimeout(settling);
    settling = window.setTimeout(settleLabels, 140);
  }

  /// Lights up a node with its links and neighbours, or nothing.
  function focus(i?: number) {
    const { t, nodes, links, layer } = drawn;
    const near = new Set<number>();
    t.links.forEach((l, e) => {
      const on = i !== undefined && l.includes(i);
      links[e].classList.toggle("on", on);
      if (on) l.forEach((n) => near.add(n));
    });
    nodes.forEach((n, k) => {
      n.classList.toggle("near", near.has(k));
      n.classList.toggle("on", k === i);
    });
    // Lit links go above the ones they cross
    const lit = (l: Element) => l.matches(".on");
    layer.append(...links.filter((l) => !lit(l)), ...links.filter(lit));
  }

  // ---- Movement ----

  function tween(ms: number, step: (k: number) => void) {
    cancelAnimationFrame(frame);
    if (calm.matches || ms === 0) return step(1);
    const start = performance.now();
    const tick = (now: number) => {
      const x = Math.min(Math.max((now - start) / ms, 0), 1);
      step(1 - (1 - x) ** 4);
      if (x < 1) frame = requestAnimationFrame(tick);
    };
    step(0);
    frame = requestAnimationFrame(tick);
  }

  /// Shows a topology; its nodes glide from where the last one had them.
  function show(t: Topology, ms: number) {
    const before = at.map(toScreen);
    const to = layout(t);
    view = { k: 1, x: 0, y: 0 };
    draw(t);
    at = to;
    settleLabels();
    tween(ms, (k) => {
      at = to.map((p, i) => mix(before[i % (before.length || 1)] ?? p, p, k));
      drawn.layer.style.opacity = String(Math.max(0, (k - 0.35) / 0.65));
      paint();
    });
  }

  /// A zoom may cut the arrival short; this puts the nodes where they were going.
  function arrive() {
    cancelAnimationFrame(frame);
    if (drawn.layer.style.opacity === "1") return;
    at = layout(drawn.t);
    drawn.layer.style.opacity = "1";
  }

  /// Other labels: nodes and view stay where they are.
  function relabel() {
    arrive();
    draw(drawn.t);
    drawn.layer.style.opacity = "1";
    paint();
    settleLabels();
  }

  function glide(to: View, ms: number) {
    arrive();
    const from = { ...view };
    tween(ms, (s) => {
      view = { k: from.k + (to.k - from.k) * s, x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s };
      paint();
    });
    settleSoon();
  }

  function zoomAt(factor: number, [cx, cy]: XY, ms: number) {
    const k = Math.min(Math.max(view.k * factor, ZOOM.min), ZOOM.max);
    glide({ k, x: cx - ((cx - view.x) * k) / view.k, y: cy - ((cy - view.y) * k) / view.k }, ms);
  }

  function fitView() {
    arrive();
    const b = box(drawn.t);
    const [xs, ys] = [at.map((p) => p[0]), at.map((p) => p[1])];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.min(b.w / (x1 - x0), b.h / (y1 - y0));
    glide({ k, x: b.x + b.w / 2 - ((x0 + x1) / 2) * k, y: b.y + b.h / 2 - ((y0 + y1) / 2) * k }, 260);
  }

  stage.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const lines = e.deltaMode === 1 ? 16 : 1;
      zoomAt(Math.exp(-e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.0016)), [e.clientX, e.clientY], 0);
    },
    { passive: false },
  );

  // Dragging a node moves it, dragging the ground moves the map
  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    arrive();
    paint();
    const node = (e.target as Element).closest<SVGGElement>(".node");
    held = node ? Number(node.dataset.i) : undefined;
    const start: XY = [e.clientX, e.clientY];
    const origin: XY = held === undefined ? [view.x, view.y] : [...at[held]];
    let dragged = false;
    stage.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      const [dx, dy] = [m.clientX - start[0], m.clientY - start[1]];
      // A small slip while clicking is not a drag
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      dragged = true;
      stage.classList.add("dragging");
      if (held === undefined) view = { ...view, x: origin[0] + dx, y: origin[1] + dy };
      else at[held] = [origin[0] + dx / view.k, origin[1] + dy / view.k];
      paint();
    };
    const end = () => {
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerup", end);
      stage.removeEventListener("pointercancel", end);
      stage.classList.remove("dragging");
      if (held !== undefined && dragged) {
        save();
        settleLabels();
        host.moved();
      }
      held = undefined;
    };
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
  });

  return {
    show,
    relabel,
    fit: fitView,
    /// Around the middle of the map
    zoom(factor: number) {
      const { left } = host.room();
      zoomAt(factor, [left + (innerWidth - left) / 2, innerHeight / 2], 200);
    },
    isMoved: () => saved(drawn.t).get() !== undefined,
    /// Puts moved nodes back.
    reset() {
      saved(drawn.t).set();
      show(drawn.t, 420);
    },
  };
}
