import { expect, test } from "vitest";
import { clickNode, parseP, setEnd, validPair } from "./input";

test("two clicks choose a pair, a third starts over", () => {
  const one = clickNode({}, 4);
  expect(one).toEqual({ from: 4 });
  const two = clickNode(one, 7);
  expect(two).toEqual({ from: 4, to: 7 });
  expect(clickNode(two, 7)).toEqual({ from: 7 });
});

test("clicking the start again goes back to all pairs", () => {
  expect(clickNode({ from: 4 }, 4)).toEqual({});
});

test("the menu changes one end and never pairs a node with itself", () => {
  expect(setEnd({ from: 1, to: 2 }, "from", 3)).toEqual({ from: 3, to: 2 });
  expect(setEnd({ from: 1, to: 2 }, "from", 2)).toEqual({ from: 2 });
  expect(setEnd({ from: 1, to: 2 }, "to", 5)).toEqual({ from: 1, to: 5 });
  expect(setEnd({}, "to", 5)).toEqual({ from: 5 });
});

test("a saved pair must fit the topology", () => {
  expect(validPair({ from: 3, to: 20 }, 10)).toEqual({ from: 3 });
  expect(validPair({ from: 20, to: 3 }, 10)).toEqual({});
});

test("p is a number from 0 to 1", () => {
  expect(parseP(" 0,99 ")).toBe(0.99);
  expect(parseP("1")).toBe(1);
  for (const bad of ["", "1.2", "-0.1", "abc"]) expect(parseP(bad)).toBeNull();
});
