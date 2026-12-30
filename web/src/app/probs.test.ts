import { expect, test } from "vitest";
import { completeOwn, completeProbs, ownCount, withOwn } from "./probs";

test("nodes start at 0.99 and links never fail", () => {
  expect(completeProbs({})).toEqual({ node: 0.99, link: 1 });
  expect(completeProbs({ node: 0, link: 7 })).toEqual({ node: 0, link: 1 });
});

test("a node gets its own p and gives it back", () => {
  const own = withOwn({ node: {}, link: {} }, "node", 3, 0.5);
  expect(own).toEqual({ node: { 3: 0.5 }, link: {} });
  expect(ownCount(own, "node")).toBe(1);
  expect(withOwn(own, "node", 3)).toEqual({ node: {}, link: {} });
});

test("saved p's must fit the topology", () => {
  expect(completeOwn({ node: { 2: 0.5, 40: 0.5, 1: 3 } }, { node: 10, link: 10 })).toEqual({ node: { 2: 0.5 }, link: {} });
});
