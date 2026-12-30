// The run button at the end of the line. With a run on its way on show, it stops that one, and
// the line fills up as pairs come in; otherwise it starts the next.
import { button, icon, span } from "./dom";
import { advice, failMark } from "./failed";
import { isLong, warning } from "./long";
import { closePanel, togglePanel } from "./panel";
import { progressText } from "./parts";
import * as settings from "./settings";
import type { Order, Task } from "./tasks";

export type RunHost = {
  /// What the choices ask for now; nothing while the pair is half chosen.
  order(): Order | undefined;
  start(order: Order): void;
  /// The same run is there already, or on its way: starting it only opens that one.
  there(order: Order): "shown" | "listed" | undefined;
  stop(task: Task): void;
  /// The nodes' names in the topology file
  ids(): string[];
  /// How many threads a run can take
  threads: number;
};

export function createRun(root: HTMLElement, track: HTMLElement, host: RunHost) {
  let task: Task | undefined;
  const el = button("Run", () => {
    if (task && task.state !== "failed") return host.stop(task);
    const order = host.order();
    if (order && long(order) && !settings.warned.get()) warn(el);
    else if (order) host.start(order);
  });
  const more = button("This can take minutes", () => warn(more), icon("long"));
  more.className = "is-long";
  const status = span("status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "off"); // Not every count is read out
  const cell = span("run", el, status);
  root.append(cell);

  const long = (order: Order) => isLong(order.asked) && !host.there(order);

  /// Opens or closes the word before a long run.
  function warn(by: HTMLButtonElement) {
    const { body, go } = warning(host.threads, () => {
      closePanel();
      const order = host.order();
      if (order) host.start(order);
    });
    togglePanel({ by, cell, body, first: go });
  }

  function says(order?: Order) {
    const failed = task?.state === "failed" ? task : undefined;
    if (failed) return [failMark("Failed", () => advice(failed, host.ids()))];
    if (task) return [progressText(task)];
    return order && long(order) ? [more] : [];
  }

  /// Only what changes while a run goes on
  function tick() {
    if (task?.state !== "running") return;
    status.textContent = progressText(task);
    track.style.setProperty("--done", String(task.total === 1 ? 0.25 : task.reports.length / task.total));
  }

  function draw() {
    if (cell.querySelector(".menu")) closePanel(); // It spoke of another run
    const order = host.order();
    const [on, waits] = [task?.state === "running", task?.state === "waiting"];
    const there = order && host.there(order);
    el.disabled = !on && !waits && (!order || there === "shown");
    el.title = on || waits ? "Stop" : !order ? "Choose where the pair ends" : there === "shown" ? "Its result is on show" : there ? "Open the earlier run" : "Run";
    el.setAttribute("aria-label", el.title);
    el.classList.toggle("busy", on || waits);
    el.replaceChildren(icon(on || waits ? "stop" : "run"));
    status.replaceChildren(...says(order));
    track.classList.toggle("busy", on || waits);
    track.classList.toggle("waits", waits);
    track.classList.toggle("some", on && task!.total === 1);
    tick();
  }

  return {
    /// The choices have changed.
    draw,
    tick,
    /// The run on its way that is on show, or none.
    show(next?: Task) {
      task = next;
      draw();
    },
  };
}
