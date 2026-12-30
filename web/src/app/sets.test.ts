import { expect, test } from "vitest";
import { availabilityText, bySize, members, rowsShown, stepTimes } from "./sets";

const links: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 0]];

test("a path takes the links between its nodes", () => {
  expect(members("paths", [0, 1, 2], 4, links)).toEqual({ nodes: new Set([0, 1, 2]), links: new Set([0, 1]) });
  expect(members("paths", [0, 7, 3], 4, links)).toEqual({ nodes: new Set([0, 3]), links: new Set([3]) });
});

test("a cut takes only its own members", () => {
  expect(members("cuts", [0, 1, 6], 4, links)).toEqual({ nodes: new Set([0, 1]), links: new Set([2]) });
});

test("small sets come first, in the engine's order", () => {
  expect(bySize([[1, 2, 3], [9], [4, 5], [2, 1]])).toEqual([[9], [4, 5], [2, 1], [1, 2, 3]]);
});

test("an availability below 1 never reads 1", () => {
  expect(availabilityText(0.979415192274)).toBe("0.979415192");
  expect(availabilityText(1 - 1e-12)).toBe("0.999999999999000");
  expect(availabilityText(1)).toBe("1.000000000");
});

test("the longer list sets the rows, up to the limit", () => {
  expect(rowsShown([3, 8], 9)).toBe(8);
  expect(rowsShown([3], 9)).toBe(3);
  expect(rowsShown([10, 2905], 9)).toBe(9);
  expect(rowsShown([0], 9)).toBe(1);
});

test("cached steps have no time", () => {
  const t = { paths_ms: undefined, cuts_ms: undefined, prepare_ms: undefined, evaluate_ms: 0.5 };
  expect(stepTimes(t)).toEqual({ paths: undefined, cuts: undefined, availability: 0.5 });
});
