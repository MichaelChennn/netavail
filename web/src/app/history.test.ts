import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createHistory, KEEP, UNDO_MS, type Store } from "./history";
import { keyOf, type Run } from "./runs";

const run = (id: number, more: Partial<Run> = {}) =>
  ({ id, topology: "T", pair: {}, plan: { paths: "dfs" }, probs: { node: 0.9, link: 1 }, own: { node: {}, link: {} }, total: 1, reports: [{ src: 0, dst: 1, counts: { paths: 1 }, ms: [1] }], ...more }) as Run;
const ids = (runs: Run[]) => runs.map((r) => r.id);

function setup(old: Run[] = []) {
  const store = { load: vi.fn(async () => old), save: vi.fn(async () => {}), drop: vi.fn(async () => {}) } satisfies Store;
  const changed = vi.fn();
  return { store, changed, history: createHistory(store, changed) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test("earlier runs come first, and are read once", async () => {
  const { history, store } = setup([run(1), run(2)]);
  history.add(run(3));
  await Promise.all([history.recall("T"), history.recall("T")]);
  expect(ids(history.of("T"))).toEqual([1, 2, 3]);
  expect(store.load).toHaveBeenCalledTimes(1);
});

test("the oldest go when there are too many", async () => {
  const { history, store } = setup(Array.from({ length: KEEP }, (_, i) => run(i)));
  await history.recall("T");
  history.add(run(99));
  await vi.runAllTimersAsync();
  expect(history.of("T").length).toBe(KEEP);
  expect(store.drop).toHaveBeenCalledWith([0]);
});

test("a deleted run can be taken back for a while", () => {
  const { history, store } = setup();
  const [a, b] = [run(1), run(2, { plan: { paths: "bfs" } })];
  history.add(a);
  history.add(b);
  history.remove(a, true);
  expect([history.leaving(a) !== undefined, history.same(keyOf(a))]).toEqual([true, undefined]);
  expect(history.takeBack(a)).toBe(true);
  vi.advanceTimersByTime(UNDO_MS);
  expect(ids(history.of("T"))).toEqual([1, 2]);
  history.remove(b, false);
  vi.advanceTimersByTime(UNDO_MS);
  expect(ids(history.of("T"))).toEqual([1]);
  expect(store.drop).toHaveBeenCalledWith([2]);
});

test("only a complete run stands for the same one again", () => {
  const { history } = setup();
  const key = keyOf(run(0));
  history.add(run(1, { total: 2 }));
  history.add(run(2, { error: "more than 5 sets" }));
  expect(history.same(key)).toBeUndefined();
  history.add(run(3));
  history.add(run(4));
  expect(history.same(key)?.id).toBe(4);
  expect(history.same(keyOf(run(0, { topology: "U" })))).toBeUndefined();
});
