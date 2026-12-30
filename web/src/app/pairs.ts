// What came out for all pairs, as a matrix or a list. Picking a pair tells its
// numbers and marks it on the map; its sets are one more step away.
import type { SetKind } from "../pkg/netavail_wasm";
import { button, fig, icon, span, svg } from "./dom";
import { advice, failMark } from "./failed";
import { clickNode, type Pair } from "./input";
import { RESULTS, type Kind } from "./route";
import { brief, cachedSteps, countAll, find, kindsOf, short, took, weakest, type Report, type Run } from "./runs";
import { availabilityText } from "./sets";
import * as settings from "./settings";
import type { Look } from "./settings";
import { color, darkness, valueOf } from "./shades";
import { duration } from "./time";

export type PairsHost = {
  labels(): string[];
  numbers(): boolean;
  /// The pair in sight has changed: the one under the pointer, or else the picked one.
  looked(): void;
  openSets(pair: [number, number], kind: SetKind): void;
  /// The matrix and the list are not equally high.
  resized(): void;
};

/// A cell keeps a size that is easy to hit, whatever the number of pairs
const CELL = 20;
const GAP = 2;
/// Above and left of the cells; matches .m-body in pairs.css
const EDGE = 4;
const MOST = 520;
const ROW = 34;
const WHOLE = 160;
const LOOKS: Record<Look, string> = { matrix: "Matrix", list: "List" };

const ruler = document.createElement("canvas").getContext("2d")!;
function longest(labels: string[], font: string) {
  ruler.font = `${font} "Overpass Variable", sans-serif`;
  return Math.max(...labels.map((l) => ruler.measureText(l).width));
}
const same = (a: Pair, b: Pair) => a.from === b.from && a.to === b.to;
const place = (el: Element, x: number, y: number, width: number, height: number) =>
  Object.entries({ x, y, width, height }).forEach(([k, v]) => el.setAttribute(k, String(v)));

export function createPairs(host: PairsHost) {
  let run: Run;
  let look = settings.look.get() ?? "matrix";
  let metric: Kind = "availability";
  /// Only `from`: a station picked on the map, whose pairs these are
  let picked: Pair = {};
  let hover: Pair | undefined;
  const at = { matrix: [0, 0], list: 0 };
  let height = 0;
  /// Shows the pair in sight, and brings a picked one into view
  let mark = (_reveal: boolean) => {};

  const side = span("side all-side");
  const body = span("pairs-body");
  const pairTime = span("time of-pair");
  const tell = span("about-pair");
  const inSight = () => hover ?? picked;
  const kinds = (): Kind[] => [...(run.plan.availability ? (["availability"] as const) : []), ...kindsOf(run)];

  function pick(next: Pair) {
    const before = picked;
    picked = same(next, picked) ? {} : next;
    hover = undefined;
    // The list holds other rows for a single station
    const only = (p: Pair) => (p.to === undefined ? p.from : undefined);
    if (look === "list" && only(before) !== only(picked)) render();
    else sight(true);
    host.looked();
  }

  function point(pair?: Pair) {
    if (pair ? hover && same(pair, hover) : !hover) return;
    hover = pair;
    sight(false);
    host.looked();
  }

  /// Everything that depends on the pair in sight.
  function sight(reveal: boolean) {
    const { from, to } = inSight();
    const labels = host.labels();
    const r = from !== undefined && to !== undefined ? find(run, from, to) : undefined;
    pairTime.replaceChildren(...(r ? [span("name", `${labels[from!]} → ${labels[to!]}`), span("ms", r.ms.every((m) => m === undefined) ? "cached" : duration(took(r)))] : []));
    const open = (kind: SetKind) => {
      const el = button(RESULTS[kind], () => {
        pickOnly({ from, to });
        host.openSets([from!, to!], kind);
      }, fig(kind, String(r!.counts[kind])), icon("right"));
      el.className = "opens";
      return el;
    };
    if (from === undefined) tell.replaceChildren();
    else
      tell.replaceChildren(
        span("pair-name", labels[from], icon("to"), to === undefined ? "?" : labels[to]),
        ...(to !== undefined && !r ? [span("num", "–")] : []),
        ...(r?.availability !== undefined ? [span("num", availabilityText(r.availability))] : []),
        ...(r ? kindsOf(run).map(open) : []),
      );
    mark(reveal);
  }
  const pickOnly = (pair: Pair) => {
    picked = pair;
    hover = undefined;
  };

  // ---- The side: the weakest pair, the two times, and what the cells or columns are ----

  function buildSide() {
    const low = weakest(run);
    const { reports, total } = run;
    const big = low
      ? button("Find the pair with the lowest availability", () => {
          pickOnly({});
          pick({ from: low.src, to: low.dst });
        }, span("bound", "≥"), document.createTextNode(brief(low.availability!)))
      : span("");
    big.className = "big low";
    const part = reports.length < total ? `${reports.length}/${total}` : String(total);
    const tab = (k: Kind) => {
      const el = button(RESULTS[k], () => {
        metric = k;
        render();
      }, icon(k), span("kind", RESULTS[k]), ...(k === "availability" ? [] : [span("count", short(countAll(run, k)))]));
      el.setAttribute("aria-pressed", String(k === metric && look === "matrix"));
      // The list has a column for each, so there this only names the icons
      el.disabled = look === "list";
      return span("tab", el);
    };
    const all = span("time of-all", span("name", icon("all"), span("t", `${part} pairs`), ...(run.error ? [failMark("", () => advice(run, [], true))] : [])), span("ms", duration(run.ms)));
    const cached = cachedSteps(run).map(({ name, pairs }) =>
      span("time of-cache", span("name", name), span("ms", pairs === reports.length ? "cached" : `cached ${pairs}/${reports.length}`)));
    side.replaceChildren(big, span("times", all, ...cached, pairTime), span("tabs", ...kinds().map(tab)));
  }

  const looks = () =>
    span("looks", ...(Object.keys(LOOKS) as Look[]).map((k) => {
      const el = button(LOOKS[k], () => {
        if (look === k) return;
        look = k;
        settings.look.set(look);
        render();
        host.resized();
      }, icon(k));
      el.setAttribute("aria-pressed", String(k === look));
      return el;
    }));

  // ---- The matrix: what does not fit is reached by dragging, by the wheel, or on the small
  // picture of the whole ----

  function matrix() {
    const labels = host.labels();
    const n = labels.length;
    const wordy = !host.numbers();
    const wide = longest(labels, "850 13px");
    const [x0, y0] = [Math.ceil(wide) + 10, wordy ? Math.ceil(wide * 0.75) + 14 : 22];
    const all = n * CELL;
    const w = CELL - GAP;
    const dark = darkness(run.reports, metric);
    const fills: (string | undefined)[][] = labels.map(() => []);
    for (const r of run.reports) fills[r.src][r.dst] = fills[r.dst][r.src] = color(dark(r));

    // The names stay in sight while the cells move under them
    const top = svg("svg", { width: all + (wordy ? 60 : 0), height: y0, class: "grid" });
    const left = svg("svg", { width: x0, height: all, class: "grid" });
    const grid = svg("svg", { width: all, height: all, class: "grid" });
    const name = (attrs: Record<string, string | number>, text: string) => {
      const el = svg("text", { "dominant-baseline": "central", ...attrs });
      el.textContent = text;
      return el;
    };
    const middle = (i: number) => i * CELL + CELL / 2;
    const rows = labels.map((l, i) => name({ x: x0 - 7, y: middle(i), "text-anchor": "end" }, l));
    const cols = labels.map((l, i) =>
      wordy ? name({ transform: `translate(${middle(i)} ${y0 - 7}) rotate(-48)` }, l) : name({ x: middle(i), y: y0 - 10, "text-anchor": "middle" }, l),
    );
    left.append(...rows);
    top.append(...cols);
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) {
        const [x, y] = [b * CELL, a * CELL];
        if (a === b) grid.append(svg("line", { class: "self", x1: x + 1, y1: y + 1, x2: x + w - 1, y2: y + w - 1 }));
        else grid.append(svg("rect", { x, y, width: w, height: w, class: fills[a][b] ? "has" : "none", ...(fills[a][b] && { fill: fills[a][b] }) }));
      }
    const bands = [svg("rect", { class: "band" }), svg("rect", { class: "band" })];
    const ring = svg("g", { class: "ring-cell" }, svg("rect"), svg("rect"));
    grid.append(...bands, ring);

    const corner = span("corner");
    corner.style.width = `${x0}px`;
    const view = span("grid-box", span("m-top", corner, top), span("m-body", span("m-left", left), grid));

    // The whole, small, with a frame around what is in sight
    const dot = Math.max(2, Math.floor(WHOLE / n));
    const picture = document.createElement("canvas");
    picture.width = picture.height = n * dot;
    const ink = picture.getContext("2d")!;
    fills.forEach((row, a) => {
      for (let b = 0; b < n; b++) {
        ink.fillStyle = a === b ? "#fff" : (row[b] ?? "#ececec");
        ink.fillRect(b * dot, a * dot, dot, dot);
      }
    });
    const frame = span("frame");
    const whole = span("whole", picture, frame);
    const room = () => [view.clientWidth - x0 - EDGE, view.clientHeight - y0 - EDGE];
    const follow = () => {
      if (!view.clientWidth) return; // Not on show
      const [vw, vh] = room();
      whole.classList.toggle("fits", vw >= all && vh >= all);
      const k = picture.clientWidth / all;
      const size = { left: view.scrollLeft, top: view.scrollTop, width: Math.min(vw, all), height: Math.min(vh, all) };
      for (const [prop, v] of Object.entries(size)) frame.style.setProperty(prop, `${v * k}px`);
      at.matrix = [view.scrollLeft, view.scrollTop];
    };
    view.addEventListener("scroll", follow);
    // It opens where it was, also after the sets of a pair were in its place
    new ResizeObserver(() => {
      if (!view.clientWidth) return;
      const [x, y] = at.matrix;
      view.scrollTo(x, y);
      follow();
    }).observe(view);
    const jump = (e: PointerEvent) => {
      if (!e.buttons) return;
      const box = picture.getBoundingClientRect();
      const [vw, vh] = room();
      const k = all / box.width;
      view.scrollTo((e.clientX - box.left) * k - vw / 2, (e.clientY - box.top) * k - vh / 2);
    };
    whole.addEventListener("pointerdown", (e) => (whole.setPointerCapture(e.pointerId), jump(e)));
    whole.addEventListener("pointermove", jump);

    /// Only cells with a result
    const pairAt = (e: MouseEvent): Pair | undefined => {
      const box = grid.getBoundingClientRect();
      const [from, to] = [Math.floor((e.clientY - box.top) / CELL), Math.floor((e.clientX - box.left) / CELL)];
      return fills[from]?.[to] ? { from, to } : undefined;
    };
    let dragging = false;
    let dragged = false;
    grid.addEventListener("pointermove", (e) => !dragging && point(pairAt(e)));
    grid.addEventListener("pointerleave", () => point());
    grid.addEventListener("click", (e) => {
      const pair = pairAt(e);
      if (pair && !dragged) pick(pair);
    });
    view.addEventListener("pointerdown", (e) => {
      dragged = false;
      if (e.button !== 0 || e.pointerType === "touch") return;
      const start = [e.clientX, e.clientY];
      const from = [view.scrollLeft, view.scrollTop];
      const move = (m: PointerEvent) => {
        const [dx, dy] = [m.clientX - start[0], m.clientY - start[1]];
        // A small slip while clicking is not a drag
        if (!dragging && Math.hypot(dx, dy) < 4) return;
        dragging = dragged = true;
        view.classList.add("dragging");
        view.scrollTo(from[0] - dx, from[1] - dy);
      };
      const end = () => {
        dragging = false;
        view.classList.remove("dragging");
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", end);
        removeEventListener("pointercancel", end);
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", end);
      addEventListener("pointercancel", end);
    });

    mark = (reveal) => {
      const { from: a, to: b } = inSight();
      rows.forEach((t, i) => t.classList.toggle("in-sight", i === a || i === picked.from));
      cols.forEach((t, i) => t.classList.toggle("in-sight", i === b || i === picked.to));
      bands[0].style.display = a === undefined ? "none" : "";
      bands[1].style.display = b === undefined ? "none" : "";
      if (a !== undefined) place(bands[0], 0, a * CELL - 1, all - 1, CELL);
      if (b !== undefined) place(bands[1], b * CELL - 1, 0, CELL, all - 1);
      // The picked cell keeps its frame while the pointer goes over others
      const { from, to } = picked;
      ring.style.display = to === undefined ? "none" : "";
      if (to !== undefined) for (const r of ring.children) place(r, to * CELL - 2, from! * CELL - 2, w + 4, w + 4);
      if (!reveal || !view.clientWidth) return;
      const [vw, vh] = room();
      const near = (i: number | undefined, now: number, size: number) =>
        i === undefined || (i * CELL >= now && (i + 1) * CELL <= now + size) ? now : i * CELL - size / 2;
      view.scrollTo(near(to, view.scrollLeft, vw), near(from, view.scrollTop, vh));
    };

    const value = valueOf(metric);
    const ends = [...run.reports].sort((x, y) => dark(x) - dark(y));
    const text = (r: Report) => (metric === "availability" ? brief(value(r)) : String(value(r)));
    const bar = span("scale");
    bar.style.background = `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map(color).join()})`;
    const legend = span("legend", bar, span("ends", span("", text(ends[0])), span("", text(ends[ends.length - 1]))));
    height = Math.min(y0 + all + EDGE + 32, MOST);
    body.replaceChildren(view, span("readout", looks(), tell, whole, legend));
  }

  // ---- The list: every pair in the order of its numbers, or those of one station ----

  function list() {
    const { from: a, to: b } = picked;
    const only = b === undefined ? a : undefined;
    const reports = run.reports.filter((r) => only === undefined || r.src === only || r.dst === only);
    const labels = host.labels();
    const space = span("space");
    space.style.height = `${reports.length * ROW}px`;
    const rows = span("rows ranking", space);
    rows.style.setProperty("--row", `${ROW}px`);
    // Both names get the room of the longest one, every number that of the longest in its column
    rows.style.setProperty("--name", `${Math.ceil(longest(labels, "650 16px")) + 2}px`);
    const digits = (k: Kind) => Math.max(...run.reports.map((r) => (k === "availability" ? availabilityText(r.availability!) : String(r.counts[k])).length));
    for (const k of kinds()) rows.style.setProperty(`--${k}`, `${digits(k)}ch`);
    // The picked station stands at the left
    const pairOf = (r: Report): Pair => (r.dst === only ? { from: r.dst, to: r.src } : { from: r.src, to: r.dst });

    const draw = () => {
      const first = Math.max(0, Math.floor(rows.scrollTop / ROW) - 3);
      const count = Math.ceil(rows.clientHeight / ROW) + 6;
      const chosen = picked.to === undefined ? undefined : find(run, picked.from!, picked.to);
      space.replaceChildren(...reports.slice(first, first + count).map((r, i) => {
        const pair = pairOf(r);
        const el = span("set", span("from", labels[pair.from!]), icon("to"), span("to", labels[pair.to!]),
          ...(r.availability === undefined ? [] : [span("num", availabilityText(r.availability))]),
          ...kindsOf(run).map((k) => {
            const f = fig(k, String(r.counts[k]));
            f.classList.add(k);
            return f;
          }));
        el.style.top = `${(first + i) * ROW}px`;
        el.setAttribute("aria-selected", String(r === chosen));
        return el;
      }));
    };
    const rowAt = (e: MouseEvent) => {
      const r = reports[Math.floor((e.clientY - space.getBoundingClientRect().top) / ROW)];
      return r && pairOf(r);
    };
    rows.addEventListener("scroll", () => {
      if (rows.clientHeight) at.list = rows.scrollTop;
      draw();
    });
    new ResizeObserver(() => {
      if (!rows.clientHeight) return;
      rows.scrollTop = at.list;
      draw();
    }).observe(rows);
    rows.addEventListener("pointermove", (e) => point(rowAt(e)));
    rows.addEventListener("pointerleave", () => point());
    rows.addEventListener("click", (e) => {
      const pair = rowAt(e);
      if (pair) pick(pair);
    });
    mark = (reveal) => {
      if (!reveal) return;
      const i = picked.to === undefined ? -1 : reports.indexOf(find(run, picked.from!, picked.to)!);
      const now = rows.scrollTop;
      if (i >= 0 && (i * ROW < now || (i + 1) * ROW > now + rows.clientHeight)) rows.scrollTop = at.list = Math.max(0, (i - 3) * ROW);
      draw();
    };
    if (only !== undefined) at.list = 0;
    height = 9 * ROW + 8;
    body.replaceChildren(rows, span("readout", looks(), tell));
    rows.scrollTop = at.list;
  }

  function render() {
    buildSide();
    if (look === "matrix") matrix();
    else list();
    sight(true);
  }

  return {
    side,
    body,
    render,
    height: () => height,
    set(next: Run) {
      run = next;
      metric = next.choice.goal;
      at.matrix = [0, 0];
      at.list = 0;
      pickOnly({});
      render();
    },
    /// A station pressed on the map: the first is the start, the second the end.
    station: (i: number) => pick(clickNode(picked, i)),
    inSight,
    picked: () => picked,
  };
}
