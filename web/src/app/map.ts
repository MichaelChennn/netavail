// The map of one topology: its stations and links, zoom and pan, and nodes that can be moved.
// Node positions are in map units; the view scales the distances, not the strokes or the text.
import type { SetKind } from "../pkg/netavail_wasm";
import { svg } from "./dom";
import type { Pair } from "./input";
import { fit, placeLabels, spread, type Box, type XY } from "./layout";
import type { Of, Own } from "./probs";
import { members } from "./sets";
import * as settings from "./settings";
import { numbers, type Topology } from "./topologies";

export type MapHost = {
  /// What the panels around the map take of the window
  room(): { left: number; right: number; top: number; bottom: number };
  /// Place names where they are known, not numbers
  names(): boolean;
  /// The ends to mark with S and T
  ends(): Pair;
  /// The p's to write beside their nodes and links
  own(): Own;
  /// A node or link was clicked.
  pressed(of: Of, i: number): void;
  /// The user has moved a node.
  moved(): void;
};

/// Nodes or links to light up: all that have no p of their own, or a single one
export type Light = { of: Of; i?: number };

type View = { k: number; x: number; y: number };
type Drawn = { t: Topology; nodes: SVGGElement[]; labels: SVGTextElement[]; links: SVGGElement[]; layer: SVGGElement; tags: { el: SVGTextElement; e: number }[]; spots: Spot[] };
/// Where a place name goes, from its station, and its size
type Spot = { x: number; y: number; w: number; h: number };

const ZOOM = { min: 0.5, max: 8 };
/// Room for the sign that hangs from the top, or below the open line
const TOP = 108;
const UNDER = 48;
/// The stations of a chosen pair are bigger
const END = 4;
const BOTTOM = 64;
/// Above a panel at the bottom
const ABOVE = 74;
/// Stations, lines and names shrink with the map when a panel takes its room, down to this
const SMALLEST = 0.7;

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const ruler = document.createElement("canvas").getContext("2d")!;

const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(Math.max(k, 0), 1);
const middle = { "text-anchor": "middle", "dominant-baseline": "central" };
const mix = (a: XY, b: XY, k: number): XY => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
/// 0 for a small topology, 1 for a big one, whose stations and names are smaller
const size = (t: Topology) => (t.nodes - 10) / 40;

function bounds(xy: XY[]): Box {
  const [xs, ys] = [xy.map((p) => p[0]), xy.map((p) => p[1])];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function createMap(stage: SVGSVGElement, host: MapHost) {
  let view: View = { k: 1, x: 0, y: 0 };
  let at: XY[] = [];
  let drawn: Drawn;
  /// The node being dragged
  let held: number | undefined;
  let lit: Light | undefined;
  /// The set on show
  let marked: { kind: SetKind; set: number[] } | undefined;
  /// How the layout for the whole height was made smaller to fit above the panel
  let shrunk = { k: 1, x: 0, y: 0 };
  let small = 1;
  let frame = 0;
  let settling = 0;

  const named = (t: Topology) => host.names() && t.places !== undefined;
  const radius = (t: Topology) => small * (named(t) ? lerp(9, 7, size(t)) : lerp(17, 11.5, size(t)));
  const linkWidth = (t: Topology) => small * lerp(8, 3.6, (t.edges - 14) / 70);
  const toScreen = ([x, y]: XY): XY => [x * view.k + view.x, y * view.k + view.y];

  // ---- Where the nodes go; those the user moved stay where they were put ----

  function box(t: Topology, bottom = host.room().bottom): Box {
    const { left, right, top } = host.room();
    const width = innerWidth - left - right;
    const y = top ? top + UNDER : TOP;
    // Place names need room beside the outermost stations
    const side = Math.min(t.places ? 136 : 80, width * 0.22);
    return { x: left + side, y, w: width - 2 * side, h: innerHeight - bottom - y - (bottom ? ABOVE : BOTTOM) };
  }

  const saved = (t: Topology) => settings.moved(t.name, t.nodes);
  // Saved in units of the box, around its centre, so that they fit any window
  const unit = (b: Box) => Math.min(b.w, b.h);

  function layout(t: Topology): XY[] {
    const xy = fullLayout(t);
    shrunk = { k: 1, x: 0, y: 0 };
    if (host.room().bottom) {
      const b = box(t);
      const { x, y, w, h } = bounds(xy);
      const k = Math.min(1, b.w / w, b.h / h);
      shrunk = { k, x: b.x + b.w / 2 - (x + w / 2) * k, y: b.y + b.h / 2 - (y + h / 2) * k };
    }
    small = Math.max(shrunk.k, SMALLEST);
    const now = xy.map(([x, y]): XY => [x * shrunk.k + shrunk.x, y * shrunk.k + shrunk.y]);
    // Close to each other, stations would touch now
    return shrunk.k < 1 && !saved(t).get() ? spread(now, 2 * radius(t) + 7) : now;
  }

  function fullLayout(t: Topology): XY[] {
    const b = box(t, 0);
    const moved = saved(t).get();
    if (moved) return moved.map(([x, y]) => [b.x + b.w / 2 + x * unit(b), b.y + b.h / 2 + y * unit(b)]);
    return spread(fit(t.xy, b), lerp(42, 31, size(t))); // The same with names or numbers
  }

  function save() {
    const b = box(drawn.t, 0);
    const full = at.map(([x, y]) => [(x - shrunk.x) / shrunk.k, (y - shrunk.y) / shrunk.k]);
    saved(drawn.t).set(full.map(([x, y]) => [(x - b.x - b.w / 2) / unit(b), (y - b.y - b.h / 2) / unit(b)]));
  }

  // ---- Drawing ----

  function draw(t: Topology) {
    const r = radius(t);
    // Each link has a casing under it, so crossings read as one line passing over another
    const links = t.links.map(() => svg("g", { class: "edge" }, svg("line", { class: "casing" }), svg("line", { class: "line" }), svg("line", { class: "grip" })));
    links.forEach((g, e) => (g.dataset.e = String(e)));
    const own = host.own();
    const ownText = <E extends SVGElement>(p: number, el: E) => {
      el.classList.add("own-p");
      el.textContent = String(p);
      return el;
    };
    const labels = (named(t) ? t.places! : numbers(t)).map((name, i) => {
      const text = svg("text", middle);
      text.textContent = name;
      // A p of its own follows the name; a number leaves no room, so there it goes under the station
      if (named(t) && i in own.node) text.append(ownText(own.node[i], svg("tspan", { dx: 5 })));
      return text;
    });
    const nodes = labels.map((label, i) => {
      const g = svg("g", { class: "node" }, svg("rect", { class: "plate" }), svg("circle", { class: "dot", r }), svg("path", { class: "cross", d: "M-4-4 4 4M4-4-4 4" }), label, svg("circle", { class: "hit", r: Math.max(r, 14) }));
      if (!named(t) && i in own.node) g.append(ownText(own.node[i], svg("text", { ...middle, y: r + 13 })));
      g.dataset.i = String(i);
      g.addEventListener("pointerenter", () => held === undefined && focus(i));
      g.addEventListener("pointerleave", () => held === undefined && focus());
      return g;
    });
    const layer = svg("g", {}, ...links);
    const tags = Object.entries(own.link).map(([e, p]) => ({ e: Number(e), el: ownText(p, svg("text", middle)) }));
    if (t !== drawn?.t) lit = marked = undefined;
    drawn = { t, nodes, labels, links, layer, tags, spots: [] };
    stage.setAttribute("aria-label", t.name);
    stage.classList.toggle("named", named(t));
    stage.style.setProperty("--link", `${linkWidth(t)}px`);
    stage.style.setProperty("--r", `${r}px`);
    stage.style.setProperty("--id", `${small * lerp(15, 11, size(t))}px`);
    stage.replaceChildren(layer, svg("g", {}, ...tags.map((g) => g.el)), svg("g", {}, ...nodes));
    markEnds();
    light(lit);
    showSet();
  }

  /// Writes S and T in the stations, or on a badge at the corner when they hold a number.
  function markEnds() {
    const { t, nodes } = drawn;
    const { from, to } = host.ends();
    stage.querySelectorAll(".mark").forEach((m) => m.remove());
    nodes.forEach((n, i) => {
      const end = i === from || i === to;
      n.classList.toggle("end", end);
      n.querySelector(".dot")!.setAttribute("r", String(radius(t) + (end ? END : 0)));
      seat(i);
    });
    for (const [letter, i] of [["S", from], ["T", to]] as const) {
      if (i === undefined) continue;
      const text = svg("text", { ...middle, class: "letter" });
      text.textContent = letter;
      const mark = svg("g", { class: "mark" }, text);
      if (!named(t)) {
        const corner = (radius(t) + END) * 0.95;
        mark.classList.add("badge");
        mark.setAttribute("transform", `translate(${corner} ${-corner})`);
        mark.prepend(svg("rect", { x: -9, y: -9, width: 18, height: 18 }));
      }
      nodes[i].querySelector(".hit")!.before(mark);
      // Its name sign goes above the other stations
      nodes[i].parentNode!.append(nodes[i]);
    }
  }

  function light(what?: Light) {
    lit = what;
    const own = host.own();
    const on = (of: Of, i: number) => what?.of === of && (what.i === undefined ? !(i in own[of]) : what.i === i);
    drawn.nodes.forEach((n, i) => n.classList.toggle("lit", on("node", i)));
    drawn.links.forEach((l, i) => l.classList.toggle("lit", on("link", i)));
  }

  /// A path goes through, a cut stops everything.
  function showSet() {
    const { t, nodes, links } = drawn;
    const [path, cut] = [marked?.kind === "paths", marked?.kind === "cuts"];
    const on = marked && members(marked.kind, marked.set, t.nodes, t.links);
    stage.classList.toggle("shows-path", path);
    stage.classList.toggle("shows-cut", cut);
    nodes.forEach((n, i) => {
      const has = on?.nodes.has(i) ?? false;
      n.classList.toggle("in", path && has);
      n.classList.toggle("no", cut && has);
    });
    links.forEach((l, i) => {
      const has = on?.links.has(i) ?? false;
      l.classList.toggle("in", path && has);
      l.classList.toggle("no", cut && has);
      // Nothing gets through a failed node
      l.classList.toggle("dead", cut && t.links[i].some((n) => on!.nodes.has(n)));
    });
    stack();
  }

  /// Lit links go above the ones they cross.
  function stack() {
    const { links, layer } = drawn;
    const up = (l: Element) => l.matches(".on, .in");
    layer.append(...links.filter((l) => !up(l)), ...links.filter(up));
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
    for (const { el, e } of drawn.tags) {
      const [a, b] = drawn.t.links[e];
      el.setAttribute("x", ((p[a][0] + p[b][0]) / 2).toFixed(2));
      el.setAttribute("y", ((p[a][1] + p[b][1]) / 2).toFixed(2));
    }
  }

  /// Place names choose their side again once a zoom or a move has settled.
  function settleLabels() {
    const { t, labels } = drawn;
    if (!named(t)) return;
    const px = small * lerp(15, 12.5, size(t));
    stage.style.setProperty("--city", `${px}px`);
    ruler.font = `650 ${px}px "Overpass Variable", sans-serif`;
    const widths = labels.map((l) => ruler.measureText(l.textContent!).width + 4);
    const spots = placeLabels(at.map(toScreen), t.links, widths, radius(t) + 2, px + 2);
    labels.forEach((label, i) => {
      const [x, y] = spots[i] ?? [0, -radius(t) - px / 2 - 5];
      label.classList.toggle("crowded", spots[i] === null);
      drawn.spots[i] = { x, y, w: widths[i] + 10, h: px + 9 };
      seat(i);
    });
  }

  /// Puts a name in its place. The sign of a chosen end moves out until it only touches the
  /// bigger station, also when it sits at a corner.
  function seat(i: number) {
    const spot = drawn.spots[i];
    if (!spot) return;
    let { x, y } = spot;
    const { w, h } = spot;
    if (drawn.nodes[i].classList.contains("end")) {
      const far = Math.hypot(x, y);
      const gap = () => Math.hypot(Math.max(Math.abs(x) - w / 2, 0), Math.max(Math.abs(y) - h / 2, 0));
      while (gap() < radius(drawn.t) + END) [x, y] = [x + spot.x / far, y + spot.y / far];
    }
    const put = (el: Element, attrs: Record<string, number>) => Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v.toFixed(1)));
    put(drawn.labels[i], { x, y });
    put(drawn.nodes[i].querySelector(".plate")!, { x: x - w / 2, y: y - h / 2, width: w, height: h });
  }

  function settleSoon() {
    clearTimeout(settling);
    settling = window.setTimeout(settleLabels, 140);
  }

  /// Lights up a node with its links and neighbours, or nothing.
  function focus(i?: number) {
    const { t, nodes, links } = drawn;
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
    stack();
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
    const { x, y, w, h } = bounds(at);
    const k = Math.min(b.w / w, b.h / h);
    glide({ k, x: b.x + b.w / 2 - (x + w / 2) * k, y: b.y + b.h / 2 - (y + h / 2) * k }, 260);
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
    const link = (e.target as Element).closest<SVGGElement>(".edge")?.dataset.e;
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
    const end = (up: PointerEvent) => {
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerup", end);
      stage.removeEventListener("pointercancel", end);
      stage.classList.remove("dragging");
      const node = held;
      held = undefined;
      if (dragged) {
        if (node === undefined) return;
        save();
        settleLabels();
        host.moved();
      } else if (up.type === "pointerup") {
        if (node !== undefined) host.pressed("node", node);
        else if (link !== undefined) host.pressed("link", Number(link));
      }
    };
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
  });

  return {
    show,
    relabel,
    /// The chosen pair has changed.
    markEnds() {
      markEnds();
      paint();
    },
    light,
    /// Shows a set of the pair, or none.
    mark(kind?: SetKind, set?: number[]) {
      marked = kind && set && { kind, set };
      showSet();
    },
    fit: fitView,
    /// Around the middle of the map
    zoom(factor: number) {
      const { left, right, top, bottom } = host.room();
      zoomAt(factor, [(left + innerWidth - right) / 2, (top + innerHeight - bottom) / 2], 200);
    },
    isMoved: () => saved(drawn.t).get() !== undefined,
    /// Puts moved nodes back.
    reset() {
      saved(drawn.t).set();
      show(drawn.t, 420);
    },
  };
}
