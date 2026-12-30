// The sign that hangs from the top while a run is on show: which one, and what came out.
// Pressing it opens the line, the cross leaves the run.
import { button, fig, icon, span } from "./dom";
import { pairIcons, progress } from "./parts";
import { brief, countAll, isAll, outcome, short, weakest, type Run } from "./runs";
import type { Task } from "./tasks";

export type SignHost = {
  labels(): string[];
  openLine(): void;
  /// Back to the topology itself
  leave(): void;
};

/// A single pair's result, or what sums up all of them
function summary(run: Run): string {
  const { goal } = run.choice;
  if (!isAll(run)) return outcome(run);
  if (goal !== "availability") return short(countAll(run, goal));
  const low = weakest(run);
  return low ? `≥ ${brief(low.availability!)}` : "";
}

export function createSign(root: HTMLElement, host: SignHost) {
  function show(what: Run | Task, leave: string, ...result: Node[]) {
    root.replaceChildren(
      button("Show the algorithms", host.openLine, ...pairIcons(what.pair, host.labels()), ...result),
      button(leave, host.leave, icon("close")),
    );
  }
  return {
    clear: () => root.replaceChildren(),
    run: (run: Run) => show(run, "Back to the topology", span("res", fig(run.choice.goal, summary(run)))),
    task: (task: Task) => show(task, "Back to the topology; the run goes on", span(`res on-way ${task.state}`, span("ring-dot"), progress(task))),
    focus: () => (root.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true }),
  };
}
