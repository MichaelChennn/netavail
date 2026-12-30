// What came out for one pair, in a panel at the bottom that can be pulled up. Each of its sets is
// a small line of its own; choosing one shows it on the map.
import type { SetKind } from "../pkg/netavail_wasm";
import { Cancelled } from "../pool";
import { info } from "./card";
import { button, icon, span } from "./dom";
import type { Redo } from "./engine";
import { LINE } from "./line";
import { elapsed, stepList } from "./parts";
import { RESULTS } from "./route";
import { find, kindsOf, stepsOf, type Report, type Run } from "./runs";
import { availabilityText, bySize, rowsShown, type Sets } from "./sets";
import { clock, duration } from "./time";

export type ResultHost = {
  labels(): string[];
  /// The ends of each link: in a run where links can fail, set member n + i is link i.
  links(): [number, number][];
  numbers(): boolean;
  /// Shows a set on the map, or none.
  mark(kind?: SetKind, set?: number[]): void;
  /// The sets of a pair; nothing when they are gone and `anew` is not set.
  sets(run: Run, report: Report, anew: boolean): Promise<Sets | undefined>;
  stopSets(): void;
  /// Computes sets that take long again. It goes on when something else is on show.
  redo(run: Run, report: Report): Promise<Sets | undefined>;
  redoing(run: Run, report: Report): Redo | undefined;
  /// How long they took, in ms
  cost(run: Run, report: Report): number;
  /// The panel has another height; `ms` for the map to follow.
  resized(ms: number): void;
};

/// What stays for the map at least
const MAP_MIN = 270;
const MIN = 120;
/// Rows the panel opens with at most; pulled up, it shows more
const MOST_ROWS = 7;
/// Border and scrollbar
const EXTRA = 20;
/// Sets that took longer than this are only computed again when asked for
const ASK_MS = 1000;
const QUIET_MS = 150;

export function createResult(root: HTMLElement, host: ResultHost) {
  let run: Run | undefined;
  /// The pair on show, and its sets once they are there
  let report: Report | undefined;
  let sets: Sets = {};
  let stale = false;
  let kind: SetKind = "paths";
  let chosen: number | undefined;
  let folded = false;
  /// Where the user pulled it for this pair; 0 is the height that fits
  let height = 0;

  const pull = button("", () => {}, icon("down"));
  pull.className = "pull";
  const big = span("big");
  const tabs = span("tabs");
  const space = span("space");
  const rows = span("rows", space);
  rows.tabIndex = 0;
  rows.setAttribute("role", "listbox");
  const times = span("times");
  const edge = span("pull-edge");
  /// In place of the sets: the button to compute them, or to stop that
  const wait = span("wait");
  root.replaceChildren(edge, pull, span("side", big, times, tabs), span("body", rows, wait));

  const clamp = (h: number) => Math.max(MIN, Math.min(h, innerHeight - LINE - MAP_MIN));
  /// How much of the window the panel takes.
  const foot = () => (run && !folded ? clamp(height || fitting()) : 0);

  /// As high as the longer of the two lists, up to a limit, and as the numbers beside it.
  function fitting() {
    const counts = kindsOf(run!).map((k) => report!.counts[k] ?? 0);
    const side = [big, times, tabs].reduce((sum, el) => sum + el.offsetHeight, 0);
    return Math.max(rowsShown(counts, MOST_ROWS) * size().row + EXTRA, side + 4);
  }

  function place(ms?: number) {
    root.classList.toggle("shown", run !== undefined);
    root.classList.toggle("folded-down", folded);
    root.classList.toggle("stale", stale);
    root.inert = run === undefined;
    pull.title = folded ? "Show the result" : "Fold the result; drag to resize, double-click the edge to fit";
    pull.setAttribute("aria-label", pull.title);
    pull.setAttribute("aria-expanded", String(!folded));
    pull.replaceChildren(icon(folded ? "up" : "down"));
    if (ms !== undefined) host.resized(ms);
    drawRows();
  }

  // ---- The sets: only the rows in sight are in the page, a pair can have thousands ----

  const list = () => sets[kind] ?? [];
  /// Stations stand under each other in every row, as far apart as the longest name needs
  const size = () => {
    if (host.numbers()) return { row: 38, node: 44 };
    const longest = Math.max(...host.labels().map((l) => l.length));
    return { row: 48, node: Math.min(Math.max(longest * 7 + 14, 84), 140) };
  };

  function drawRows() {
    const { row, node } = size();
    const all = list();
    const labels = host.labels();
    const links = host.links();
    const from = Math.max(0, Math.floor(rows.scrollTop / row) - 3);
    const to = Math.min(all.length, Math.ceil((rows.scrollTop + rows.clientHeight) / row) + 3);
    const kids: HTMLElement[] = [];
    for (let i = from; i < to; i++) {
      const stops = all[i].flatMap((n) => {
        if (n < labels.length) return [span("halt", span("halt-name", labels[n]))];
        if (kind === "paths") return []; // The line already goes over it
        const [a, b] = links[n - labels.length];
        return [span("halt over-link", span("halt-name", `${labels[a]} – ${labels[b]}`))];
      });
      const el = span("set", span("nr", String(i + 1)), span("stops", ...stops));
      el.dataset.i = String(i);
      el.id = `set-${i}`;
      el.setAttribute("role", "option");
      el.setAttribute("aria-selected", String(i === chosen));
      el.style.top = `${i * row}px`;
      kids.push(el);
    }
    space.replaceChildren(...kids);
    if (chosen === undefined) rows.removeAttribute("aria-activedescendant");
    else rows.setAttribute("aria-activedescendant", `set-${chosen}`);
    rows.style.setProperty("--row", `${row}px`);
    rows.style.setProperty("--node", `${node}px`);
  }

  /// Scrolls just far enough to see the chosen row.
  function reveal() {
    if (chosen === undefined || !rows.clientHeight) return;
    const [top, { row }] = [rows.scrollTop, size()];
    if (chosen * row < top) rows.scrollTop = chosen * row;
    else if ((chosen + 1) * row > top + rows.clientHeight) rows.scrollTop = (chosen + 1) * row - rows.clientHeight;
  }

  function choose(i?: number) {
    chosen = i;
    reveal();
    drawRows();
    host.mark(kind, i === undefined ? undefined : list()[i]);
  }

  /// Other sets, or another way of naming nodes.
  function render() {
    if (!run || !report) return;
    const { availability, counts } = report;
    big.textContent = availability === undefined ? "" : availabilityText(availability);
    big.title = availability === undefined ? "" : String(availability);
    times.replaceChildren(...stepList(stepsOf(run, report)));
    tabs.replaceChildren(
      ...kindsOf(run).map((k) => {
        const el = button(RESULTS[k], () => {
          kind = k;
          render();
          rows.scrollTop = 0;
          choose(list().length ? 0 : undefined);
        });
        el.append(icon(k), span("kind", RESULTS[k]), span("count", String(counts[k])));
        el.setAttribute("aria-pressed", String(k === kind));
        return span("tab", el, info(k));
      }),
    );
    const { row, node } = size();
    const labels = host.labels().length;
    // A link takes two nodes' room, and none on a path
    const width = (s: number[]) => s.reduce((w, n) => w + (n < labels ? node : kind === "paths" ? 0 : 2 * node), 0);
    space.style.height = `${list().length * row}px`;
    space.style.minWidth = `${72 + list().reduce((w, s) => Math.max(w, width(s)), 0)}px`;
    rows.classList.toggle("numbers", host.numbers());
    rows.classList.toggle("cut-sets", kind === "cuts");
    rows.setAttribute("aria-label", RESULTS[kind]);
    reveal();
    drawRows();
  }

  rows.addEventListener("scroll", drawRows);
  new ResizeObserver(drawRows).observe(rows);
  rows.addEventListener("click", (e) => {
    const row = (e.target as Element).closest<HTMLElement>(".set");
    if (row) choose(Number(row.dataset.i) === chosen ? undefined : Number(row.dataset.i));
  });
  rows.addEventListener("keydown", (e) => {
    const last = list().length - 1;
    const page = Math.max(1, Math.floor(rows.clientHeight / size().row) - 1);
    const now = chosen ?? -1;
    const to = { ArrowDown: now + 1, ArrowUp: now - 1, PageDown: now + page, PageUp: now - page, Home: 0, End: last }[e.key];
    if (e.key.startsWith("Arrow")) e.stopPropagation(); // Not the page's
    if (to === undefined || last < 0) return;
    e.preventDefault();
    choose(Math.min(Math.max(to, 0), last));
  });

  // ---- Pull the tab to resize, press it to fold ----

  const drag = (pull: HTMLElement) => (e: PointerEvent) => {
    if (e.button !== 0) return;
    pull.setPointerCapture(e.pointerId);
    const start = e.clientY;
    const before = foot();
    let moved = false;
    let frame = 0;
    pull.onpointermove = (m) => {
      if (!moved && Math.abs(m.clientY - start) < 4) return;
      moved = true;
      folded = false;
      height = clamp(before + start - m.clientY);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => place(0));
    };
    pull.onpointerup = pull.onpointercancel = () => {
      pull.onpointermove = pull.onpointerup = pull.onpointercancel = null;
      dragged = moved;
    };
  };
  pull.onpointerdown = drag(pull);
  edge.onpointerdown = drag(edge);
  edge.ondblclick = () => {
    height = 0;
    place(320);
  };
  let dragged = false;
  pull.onclick = () => {
    if (!dragged) {
      folded = !folded;
      place(320);
    }
    dragged = false;
  };
  pull.onkeydown = (e) => {
    const by = { ArrowUp: 40, ArrowDown: -40 }[e.key];
    if (!by || folded) return;
    e.preventDefault();
    e.stopPropagation();
    height = clamp(foot() + by);
    place(0);
  };

  // ---- Getting the sets: at once if they are still there or were quick, else on demand ----

  function ask(what?: "run" | "stop", ms = 0) {
    root.classList.toggle("waiting", what !== undefined);
    if (!what) return wait.replaceChildren();
    const time = duration(ms);
    if (what === "run") return wait.replaceChildren(button(`Compute the sets again; it took ${time}`, () => load(true), icon("run"), span("t", time)));
    const going = run && report && host.redoing(run, report);
    const stop = button("Stop", () => (going ? going.stop() : host.stopSets()), icon("stop"));
    if (!going) return wait.replaceChildren(stop);
    wait.replaceChildren(span("again", span("ring-dot"), elapsed(going.since), span("t before", `/ ${clock(ms)}`), stop));
  }

  async function load(anew = false) {
    const [of, pair] = [run!, report!];
    const cost = host.cost(of, pair);
    const here = () => run === of && report === pair;
    ask();
    const quiet = setTimeout(() => here() && ask("stop", cost), QUIET_MS);
    try {
      const got = await (anew ? host.redo(of, pair) : host.sets(of, pair, cost < ASK_MS));
      if (!here()) return;
      clearTimeout(quiet);
      if (!got) return ask("run", cost);
      ask();
      sets = { paths: got.paths && bySize(got.paths), cuts: got.cuts && bySize(got.cuts) };
      render();
      if (!stale) choose(list().length ? 0 : undefined);
    } catch (e) {
      if (!here()) return;
      clearTimeout(quiet);
      if (e instanceof Cancelled) return ask("run", cost);
      root.classList.add("waiting");
      const text = e instanceof Error ? e.message : String(e);
      wait.replaceChildren(span("failed", icon("fail"), text));
    } finally {
      clearTimeout(quiet);
    }
  }

  return {
    foot,
    /// Other labels.
    render,
    /// Shows a run of one pair, with the first set on the map as soon as it is there; without one
    /// the panel goes away. The map has to follow.
    set(next?: Run) {
      if (!next && !run) return;
      host.stopSets();
      const same = next && next.pair.from === run?.pair.from && next.pair.to === run?.pair.to;
      if (!same) height = 0;
      run = next;
      report = next && find(next, next.pair.from!, next.pair.to!);
      sets = {};
      kind = next?.choice.goal === "cuts" ? "cuts" : "paths";
      chosen = undefined;
      stale = false;
      if (next) folded = false;
      ask();
      host.mark();
      render();
      rows.scrollTop = 0;
      place();
      if (report) load();
    },
    /// While the choices differ from those of the run, the panel is pale and the map free.
    stale(on: boolean) {
      if (!run || stale === on) return;
      stale = on;
      root.classList.toggle("stale", on);
      if (report) choose(!on && list().length ? 0 : undefined);
    },
  };
}
