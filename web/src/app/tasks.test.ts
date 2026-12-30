import { expect, test, vi } from "vitest";
import type { PairReport } from "../pkg/netavail_wasm";
import { Cancelled, type Pair } from "../pool";
import type { Run } from "./runs";
import { createTasks, type Order, type Task } from "./tasks";

const report = (src: number, dst: number, error?: string) =>
  ({ src, dst, paths: 3, cuts: undefined, availability: [0.9], error, times: { paths_ms: 1, cuts_ms: undefined, prepare_ms: 1, evaluate_ms: 1 } }) as PairReport;
const order = (topology: string, pairs: Pair[]) =>
  ({ job: { json: topology, args: {}, pairs }, asked: { topology, steps: [{ kind: "paths", name: "DFS" }], total: pairs.length } }) as unknown as Order;

/// A pool that hands in pairs when told to
function setup() {
  let give!: (r: PairReport) => void;
  let settle!: { resolve(): void; reject(e: Error): void };
  const opened: string[] = [];
  const pool = {
    open: async (json: string) => void opened.push(json) as never,
    runPairs: (_: unknown, __: unknown, on: typeof give) => new Promise<void>((resolve, reject) => ((give = on), (settle = { resolve, reject }))),
    cancel: vi.fn(),
  };
  const over: { task: Task; run?: Run }[] = [];
  const tasks = createTasks(pool, (work) => work(), { listed() {}, progress() {}, computed: async () => {}, over: (task, run) => over.push({ task, run }) });
  const ready = (n: number) => vi.waitFor(() => expect(opened.length).toBe(n)).then(() => new Promise((r) => setTimeout(r)));
  return { tasks, pool, over, opened, ready, give: (r: PairReport) => give(r), settle: () => settle };
}

test("the second waits for the first", async () => {
  const { tasks, over, opened, ready, give, settle } = setup();
  const a = tasks.add(order("A", [[0, 1]]));
  const b = tasks.add(order("B", [[0, 1]]));
  await ready(1);
  expect([a.state, b.state]).toEqual(["running", "waiting"]);
  give(report(0, 1));
  settle().resolve();
  await ready(2);
  expect(opened).toEqual(["A", "B"]);
  expect(over[0].run).toMatchObject({ topology: "A", id: a.id, reports: [{ src: 0, dst: 1 }] });
  expect(b.state).toBe("running");
});

test("a stopped one keeps its pairs, and the next waits until the pool is free", async () => {
  const { tasks, pool, over, ready, give, settle } = setup();
  const a = tasks.add(order("A", [[0, 1], [0, 2]]));
  const b = tasks.add(order("B", [[0, 1]]));
  await ready(1);
  give(report(0, 1));
  tasks.stop(a);
  expect(pool.cancel).toHaveBeenCalled();
  expect(over[0].run).toMatchObject({ total: 2, reports: [{ dst: 1 }] });
  give(report(0, 2)); // Too late
  expect(over[0].run!.reports.length).toBe(1);
  expect(b.state).toBe("waiting");
  settle().reject(new Cancelled("cancelled"));
  await ready(2);
  expect(b.state).toBe("running");
  expect(over.length).toBe(1);
});

test("a waiting one leaves the queue without stopping the other", async () => {
  const { tasks, pool, ready } = setup();
  tasks.add(order("A", [[0, 1]]));
  const b = tasks.add(order("B", [[0, 1]]));
  await ready(1);
  tasks.stop(b);
  expect(pool.cancel).not.toHaveBeenCalled();
  expect(tasks.of("B")).toEqual([]);
});

test("one that gave nothing stays with its error", async () => {
  const { tasks, over, ready, give, settle } = setup();
  const a = tasks.add(order("A", [[0, 1]]));
  await ready(1);
  give(report(0, 1, "too many sets"));
  settle().resolve();
  await vi.waitFor(() => expect(over.length).toBe(1));
  expect(over[0].run).toBeUndefined();
  expect(tasks.of("A")).toEqual([a]);
  expect(a).toMatchObject({ state: "failed", error: "too many sets" });
});
