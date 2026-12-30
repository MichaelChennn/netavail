// Small pieces that the list, the hanging sign and the result share, some of them live: their
// text goes on with a run without the rest being drawn again.
import { icon, span } from "./dom";
import type { Pair } from "./input";
import type { Asked } from "./runs";
import type { Step } from "./sets";
import type { Task } from "./tasks";
import { clock, duration } from "./time";

const isAll = ({ from, to }: Pair) => from === undefined || to === undefined;
export const pairText = (pair: Pair, labels: string[]) => (isAll(pair) ? "All pairs" : `${labels[pair.from!]} → ${labels[pair.to!]}`);
/// The two ends, or all pairs
export const pairIcons = (pair: Pair, labels: string[]) =>
  isAll(pair) ? [icon("all"), span("one", "All pairs")] : [span("one", labels[pair.from!]), icon("to"), span("one", labels[pair.to!])];

/// DFS → SDP
export const stepsText = ({ steps }: Asked) => steps.map((s) => s.name).join(" → ");

/// 0:07 for one pair, 29/1225 for all
export function progressText(task: Task) {
  if (task.state === "failed") return "Failed";
  if (task.state === "waiting") return "";
  return task.total > 1 ? `${task.reports.length}/${task.total}` : clock(performance.now() - task.since);
}

/// How far a run is, live.
export function progress(task: Task) {
  const el = span("t", progressText(task));
  el.dataset.task = String(task.id);
  return el;
}

/// The time since then, live.
export function elapsed(since: number) {
  const el = span("t", clock(performance.now() - since));
  el.dataset.since = String(since);
  return el;
}

/// Brings the live texts up to date; `--done` fills the ring beside them.
export function tick(task?: Task) {
  for (const el of document.querySelectorAll<HTMLElement>("[data-since]")) el.textContent = clock(performance.now() - Number(el.dataset.since));
  if (!task) return;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-task="${task.id}"]`)) {
    el.textContent = progressText(task);
    el.closest<HTMLElement>(".ran, .on-way")?.style.setProperty("--done", String(task.reports.length / task.total));
  }
}

/// How long the steps of one pair took. They add up to the total: loading the topology and
/// passing messages do not count.
export function stepList(steps: Step[]) {
  const row = (name: string, ms: string, className = "") => span(`time ${className}`, span("name", name), span("ms", ms));
  const total = steps.reduce((sum, s) => sum + (s.ms ?? 0), 0);
  return [...steps.map((s) => row(s.name, s.ms === undefined ? "cached" : duration(s.ms))), row("Total", duration(total), "sum")];
}
