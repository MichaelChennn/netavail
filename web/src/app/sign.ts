// The sign that hangs from the top while a run is on show: which one, and what came out.
// Pressing it opens the line, the cross leaves the run.
import { button, fig, icon, span } from "./dom";
import type { Pair } from "./input";
import { pairIcons, progress } from "./parts";
import { brief, countAll, find, isAll, resultOf, short, weakest, type Run } from "./runs";
import type { Task } from "./tasks";

export type SignHost = {
  labels(): string[];
  /// The pair picked among all of them
  picked(): Pair;
  openLine(): void;
  /// Back to the topology itself
  leave(): void;
};

/// What sums up all pairs
function summary(run: Run): string {
  const { goal } = run.choice;
  if (goal !== "availability") return short(countAll(run, goal));
  const low = weakest(run);
  return low ? `≥ ${brief(low.availability!)}` : "";
}

export function createSign(root: HTMLElement, host: SignHost) {
  function show(pair: Pair, leave: string, ...result: Node[]) {
    root.replaceChildren(
      button("Show the algorithms", host.openLine, ...pairIcons(pair, host.labels()), ...result),
      button(leave, host.leave, icon("close")),
    );
  }
  return {
    clear: () => root.replaceChildren(),
    run(run: Run) {
      const { goal } = run.choice;
      const pair = isAll(run) ? host.picked() : run.pair;
      const one = pair.from !== undefined && pair.to !== undefined ? find(run, pair.from, pair.to) : undefined;
      show(one ? pair : {}, "Back to the topology", span("res", fig(goal, one ? resultOf(one, goal) : summary(run))));
    },
    task: (task: Task) => show(task.pair, "Back to the topology; the run goes on", span(`res on-way ${task.state}`, span("ring-dot"), progress(task))),
    focus: () => (root.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true }),
  };
}
