import { expect, test, vi } from "vitest";
import type { Reply, Request } from "../protocol";
import { Cancelled, Pool, type Port } from "../pool";
import { createEngine } from "./engine";
import type { Report, Run } from "./runs";
import type { Order } from "./tasks";

const PATHS = [[0, 2, 1], [0, 1]];
const plan = { paths: "dfs" };
const order = { job: { json: "{}", args: { plan, probs: ["file"] }, pairs: [[0, 1]] }, asked: { topology: "T", pair: { from: 0, to: 1 }, plan, links: false, steps: [{ kind: "paths", name: "DFS" }], total: 1 } } as unknown as Order;
const report = { src: 0, dst: 1 } as Report;
/// From an earlier visit: no Worker has its sets
const old = { ...order.asked, id: 7 } as unknown as Run;

/// Workers that keep the sets of what they ran. While `slow`, one that computes never answers.
function setup() {
  const state = { slow: false };
  const ports: { calls: string[]; ended: boolean }[] = [];
  const spawn = (): Port => {
    const me = { calls: [] as string[], ended: false };
    let has = false;
    ports.push(me);
    const port: Port = {
      onmessage: null,
      terminate: () => void (me.ended = true),
      postMessage({ id, method }: Request) {
        me.calls.push(method);
        if (method === "runPair" && state.slow) return;
        if (method === "runPair") has = true;
        const value = { open: { graph: "g" }, runPair: { src: 0, dst: 1, paths: 2, availability: [], times: {} }, sets: { sets: has ? PATHS : undefined } }[method as string];
        queueMicrotask(() => port.onmessage?.({ data: { id, ok: true, value } } as MessageEvent<Reply>));
      },
    };
    return port;
  };
  const over = vi.fn();
  const redone = vi.fn();
  const engine = createEngine(new Pool(spawn, 1), spawn, { json: () => "{}", listed() {}, progress() {}, over, redone });
  return { engine, state, ports, over, redone };
}

test("the sets of a run that just ended are on the page", async () => {
  const { engine, ports, over } = setup();
  engine.tasks.add(order);
  await vi.waitFor(() => expect(over).toHaveBeenCalled());
  const calls = ports[0].calls.length;
  expect(await engine.sets(over.mock.calls[0][1], report, false)).toEqual({ paths: PATHS });
  expect([ports.length, ports[0].calls.length]).toEqual([1, calls]);
});

test("sets that are gone are only computed again when asked for, beside the runs", async () => {
  const { engine, ports } = setup();
  expect(await engine.sets(old, report, false)).toBeUndefined();
  expect(ports.flatMap((p) => p.calls)).not.toContain("runPair");
  expect(await engine.sets(old, report, true)).toEqual({ paths: PATHS });
  expect(ports[0].calls).not.toContain("runPair");
});

test("another question drops the one before", async () => {
  const { engine } = setup();
  const first = engine.sets(old, report, true);
  engine.stopSets();
  await expect(first).rejects.toThrow(Cancelled);
});

test("long ones go on in a Worker of their own, and stay on the page", async () => {
  const { engine, ports, redone } = setup();
  const sets = engine.redo(old, report);
  expect(engine.redoing(old)?.run).toBe(old);
  expect(await sets).toEqual({ paths: PATHS });
  expect(redone).toHaveBeenCalledWith(old, true);
  expect([engine.redoing(old, report), ports[1].ended]).toEqual([undefined, true]);
  expect(await engine.sets(old, report, false)).toEqual({ paths: PATHS });
});

test("stopping one ends its Worker", async () => {
  const { engine, state, ports, redone } = setup();
  state.slow = true;
  const sets = engine.redo(old, report);
  engine.redoing(old, report)!.stop();
  await expect(sets).rejects.toThrow(Cancelled);
  expect(redone).toHaveBeenCalledWith(old, false);
  expect(ports[1].ended).toBe(true);
});
