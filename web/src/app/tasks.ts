// Runs on their way. One is computed at a time, so that none takes threads from
// another and the times hold; the others wait. They go on whatever is on the screen.
import type { PairReport } from "../pkg/netavail_wasm";
import type { Pool } from "../pool";
import type { Job } from "./job";
import { reportOf, type Asked, type Run } from "./runs";

export type Order = { job: Job; asked: Asked };
/// A failed one stays until it is put away.
export type Task = Asked & { id: number; job: Job; state: "waiting" | "running" | "failed"; since: number; reports: PairReport[]; error?: string };

export type TaskHost = {
  /// A task has started, ended or gone.
  listed(): void;
  /// A pair has come in.
  progress(task: Task): void;
  /// All pairs are in, and the Workers still have their sets.
  computed(task: Task): Promise<void>;
  /// A task is over; `run` is missing when it gave nothing.
  over(task: Task, run?: Run): void;
};

export function createTasks(pool: Pick<Pool, "open" | "runPairs" | "cancel">, alone: <T>(work: () => Promise<T>) => Promise<T>, host: TaskHost) {
  let list: Task[] = [];
  /// The pool is still letting go of a stopped one for a moment
  let busy = false;
  let last = 0;

  function end(task: Task, error?: string) {
    const good = task.reports.filter((r) => !r.error);
    const failed = task.reports.find((r) => r.error)?.error ?? error;
    list = list.filter((t) => t !== task);
    if (!good.length) {
      if (failed) {
        Object.assign(task, { state: "failed", error: failed });
        list.push(task);
      }
      return host.over(task);
    }
    const { job: _, state: _state, since, reports: _reports, error: _error, ...asked } = task;
    const reports = good.map((r) => reportOf(r, task.steps)).sort((a, b) => a.src - b.src || a.dst - b.dst);
    host.over(task, { ...asked, ms: performance.now() - since, reports, ...(failed && { error: failed }) });
  }

  async function next() {
    const task = list.find((t) => t.state === "waiting");
    if (busy || !task) return;
    busy = true;
    task.state = "running";
    task.since = performance.now();
    host.listed();
    const gone = () => !list.includes(task);
    let error: string | undefined;
    try {
      await alone(async () => {
        await pool.open(task.job.json);
        if (gone()) return;
        await pool.runPairs(task.job.args, task.job.pairs, (r) => {
          if (gone()) return;
          task.reports.push(r);
          host.progress(task);
        });
        if (!gone()) await host.computed(task);
      });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    busy = false;
    if (!gone()) end(task, error);
    next();
  }

  return {
    of: (topology: string) => list.filter((t) => t.topology === topology),
    has: (task: Task) => list.includes(task),
    running: () => list.find((t) => t.state === "running"),
    idle: () => !busy,
    add({ job, asked }: Order): Task {
      last = Math.max(Date.now(), last + 1);
      const task: Task = { ...asked, id: last, job, state: "waiting", since: 0, reports: [] };
      list.push(task);
      next();
      if (task.state === "waiting") host.listed();
      return task;
    },
    /// Takes a task off the list. What a running one has so far is kept.
    stop(task: Task) {
      if (task.state === "running") {
        pool.cancel();
        end(task);
      } else {
        list = list.filter((t) => t !== task);
        host.over(task);
      }
    },
  };
}
