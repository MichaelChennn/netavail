import { expect, test } from "vitest";
import { brief, cachedSteps, costOf, keyOf, outcome, weakest, type Report, type Run } from "./runs";

const report = (src: number, dst: number, availability: number, ms: (number | undefined)[] = [1, 2, 3]): Report => ({ src, dst, availability, counts: { paths: 4, cuts: 7 }, ms });
const run = (more: Partial<Run> = {}): Run => ({
  id: 1,
  topology: "T",
  pair: {},
  choice: { goal: "availability", paths: "dfs", cuts: "decision_tree", availability: "cut_disjoint" },
  plan: { paths: "dfs", cuts: "decision_tree", availability: "cut_disjoint" },
  probs: { node: 0.99, link: 1 },
  own: { node: {}, link: {} },
  links: false,
  steps: [{ kind: "paths", name: "DFS" }, { kind: "cuts", name: "Decision tree" }, { kind: "availability", name: "Cut disjoint" }],
  total: 3,
  ms: 9,
  reports: [report(0, 1, 0.98), report(0, 2, 0.97), report(1, 2, 0.99)],
  ...more,
});

test("the p's only count for availability", () => {
  const cuts = { paths: "dfs", cuts: "decision_tree" };
  const probs = { node: 0.9, link: 1 };
  expect(keyOf(run({ probs }))).not.toBe(keyOf(run()));
  expect(keyOf(run({ plan: cuts, probs }))).toBe(keyOf(run({ plan: cuts })));
});

test("a run says what it gave, and how far it came", () => {
  expect(outcome(run())).toBe("3");
  expect(outcome(run({ total: 1225 }))).toBe("3/1225");
  expect(outcome(run({ pair: { from: 0, to: 1 }, reports: [report(0, 1, 0.98)] }))).toBe("0.980000");
  const choice = { ...run().choice, goal: "cuts" as const };
  expect(outcome(run({ pair: { from: 0, to: 1 }, reports: [report(0, 1, 0.98)], choice }))).toBe("7");
});

test("a short availability never reads 1", () => {
  expect(brief(1 - 1e-8)).toBe("0.99999999");
  expect(brief(1)).toBe("1.000000");
});

test("finds the weakest pair", () => {
  expect(weakest(run())).toMatchObject({ src: 0, dst: 2 });
  expect(weakest(run({ reports: [] }))).toBeUndefined();
});

test("sets from the cache cost what an earlier run took", () => {
  const cached = report(1, 0, 0.98, [undefined, undefined, 3]);
  expect(costOf(run(), report(0, 1, 0.98), [])).toBe(3);
  expect(costOf(run(), cached, [run()])).toBe(3);
  expect(costOf(run(), cached, [run({ links: true })])).toBe(0);
});

test("says which steps came from the cache, and for how many pairs", () => {
  const cached = [undefined, 2, 3];
  const reports = [report(0, 1, 0.98, cached), report(0, 2, 0.97, cached), report(1, 2, 0.99)];
  expect(cachedSteps(run({ reports }))).toEqual([{ name: "DFS", pairs: 2 }]);
  expect(cachedSteps(run())).toEqual([]);
});
