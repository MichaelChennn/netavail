// The list of topologies at the left, each with a small picture of it, and under them their runs.
// Folded, only the pictures stay.
import { button, fig, icon, span, svg } from "./dom";
import type { Redo } from "./engine";
import { advice } from "./failed";
import { UNDO_MS } from "./history";
import { fit } from "./layout";
import { elapsed, pairIcons, pairText, progress, stepsText } from "./parts";
import { isAll, outcome, took, type Run } from "./runs";
import * as settings from "./settings";
import type { Task } from "./tasks";
import { duration } from "./time";
import type { Topology } from "./topologies";

export type ListHost = {
  /// A row was pressed.
  open(i: number): void;
  /// The runs that hang under a topology, those on their way last
  runs(i: number): (Run | Task)[];
  openRun(what: Run | Task): void;
  stop(task: Task): void;
  /// The sets of a run are being computed again.
  redoing(run: Run): Redo | undefined;
  remove(run: Run): void;
  /// When it was deleted, while it can still be taken back
  leaving(run: Run): number | undefined;
  takeBack(run: Run): void;
  /// The names of a topology's nodes
  labels(i: number): string[];
  /// The list has another width.
  resized(): void;
};

function thumb(t: Topology) {
  const [w, h, dot] = [44, 38, 1.6];
  const xy = fit(settings.moved(t.name, t.nodes).get() ?? t.xy, { x: 3, y: 3, w: w - 6, h: h - 6 });
  const at = (i: number) => xy[i].map((v) => v.toFixed(1)).join();
  return svg(
    "svg",
    { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: "thumb", "aria-hidden": "true" },
    svg("path", { d: t.links.map(([a, b]) => `M${at(a)}L${at(b)}`).join("") }),
    ...xy.map(([x, y]) => svg("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: dot })),
  );
}

const isTask = (what: Run | Task): what is Task => "job" in what;
const SAYS = { waiting: "Waits for the run before it", running: "Running" };
const DROPS = { waiting: ["Take it out of the queue", "close"], running: ["Stop", "stop"], failed: ["Put it away", "trash"] } as const;

export function createList(root: HTMLElement, fold: HTMLButtonElement, topologies: Topology[], host: ListHost) {
  let folded = settings.folded.get() ?? false;
  let current = 0;
  /// The run on show
  let on: number | undefined;
  const rows = topologies.map((t, i) => {
    const counts = span("counts", icon("node"), String(t.nodes), icon("link"), String(t.edges));
    return button(t.name, () => host.open(i), thumb(t), span("name", t.name), counts);
  });
  root.replaceChildren(...rows);

  // ---- The runs hang under their topology, like the stations of a branch ----

  function runRow(className: string, what: Run | Task, labels: string[], says: string, result: HTMLElement, drop: HTMLButtonElement) {
    const text = `${pairText(what.pair, labels)}\n${stepsText(what)}\n${says}`;
    const open = button(text, () => host.openRun(what), span("stop-dot"), span("what-ran", ...pairIcons(what.pair, labels)), result);
    const row = span(`ran ${className}`, open, drop);
    drop.className = "drop";
    row.dataset.run = String(what.id);
    return row;
  }

  function taskRow(task: Task, labels: string[]) {
    const [title, look] = DROPS[task.state];
    const says = task.state === "failed" ? advice(task, []).title : SAYS[task.state];
    const result = span("fig", task.state === "failed" ? icon("fail") : progress(task));
    return runRow(`${task.state} ${task.total > 1 ? "many" : ""}`, task, labels, says, result, button(title, () => host.stop(task), icon(look)));
  }

  /// Just deleted: struck through, and a press takes it back.
  function leavingRow(run: Run, labels: string[], since: number) {
    const row = span("ran leaving", button("Undo", () => host.takeBack(run), span("what-ran", ...pairIcons(run.pair, labels)), icon("undo"), span("left")));
    row.dataset.run = String(run.id);
    // The rows are made anew at times; the bar goes on from where it was
    row.style.setProperty("--since", `${since - performance.now()}ms`);
    row.style.setProperty("--undo", `${UNDO_MS}ms`);
    return row;
  }

  function doneRow(run: Run, labels: string[]) {
    const since = host.leaving(run);
    if (since !== undefined) return leavingRow(run, labels, since);
    const time = `${duration(isAll(run) ? run.ms : took(run.reports[0]))}${run.error ? "\nSome pairs failed" : ""}`;
    const again = host.redoing(run);
    if (!again) return runRow(run.unseen ? "unseen" : "", run, labels, time, fig(run.choice.goal, outcome(run)), button("Delete this run", () => host.remove(run), icon("trash")));
    return runRow("running", run, labels, `${time}\nComputing its sets again`, span("fig", elapsed(again.since)), button("Stop", again.stop, icon("stop")));
  }

  const rowOf = (id?: number) => root.querySelector<HTMLElement>(`[data-run="${id}"]`);
  const shown = () => rowOf(on) ?? rows[current];
  const reveal = () => shown().scrollIntoView({ block: "nearest" });

  /// The runs have changed. The rows of the topologies stay, and so does the focus.
  function draw() {
    const focused = document.activeElement?.closest<HTMLElement>(".ran");
    const id = focused && root.contains(focused) ? Number(focused.dataset.run) : undefined;
    root.querySelectorAll(".ran").forEach((r) => r.remove());
    rows.forEach((row, i) => {
      const labels = host.labels(i);
      row.after(...host.runs(i).map((what) => (isTask(what) ? taskRow(what, labels) : doneRow(what, labels))));
    });
    drawCurrent();
    if (id !== undefined) (rowOf(id)?.querySelector("button") ?? rows[current]).focus({ preventScroll: true });
  }

  /// Yellow is what the map shows: a run, or the topology itself.
  function drawCurrent() {
    for (const el of root.children) el.removeAttribute("aria-current");
    rows.forEach((row, i) => row.classList.toggle("here", i === current));
    shown().setAttribute("aria-current", "true");
  }

  function drawFold() {
    document.documentElement.classList.toggle("folded", folded);
    fold.title = folded ? "Show the list" : "Fold the list";
    fold.setAttribute("aria-label", fold.title);
    fold.setAttribute("aria-expanded", String(!folded));
    fold.replaceChildren(icon(folded ? "unfold" : "fold"));
  }

  function toggle() {
    folded = !folded;
    settings.folded.set(folded);
    drawFold();
    reveal();
    host.resized();
  }
  fold.onclick = toggle;
  drawFold();

  return {
    toggle,
    /// Matches #gallery in list.css
    width: () => (folded ? 72 : 288),
    draw,
    /// What is on show: a topology, or one of its runs.
    mark(i: number, run?: number) {
      const focused = root.contains(document.activeElement);
      [current, on] = [i, run];
      draw();
      reveal();
      if (focused) (rowOf(on)?.querySelector("button") ?? rows[i]).focus({ preventScroll: true });
    },
    /// The nodes of a topology were moved.
    redraw: (i: number) => rows[i].querySelector(".thumb")!.replaceWith(thumb(topologies[i])),
  };
}
