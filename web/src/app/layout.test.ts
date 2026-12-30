import { expect, test } from "vitest";
import { closeGaps, fit, placeLabels, spread, type XY } from "./layout";

const grid: XY[] = Array.from({ length: 16 }, (_, i) => [i % 4, Math.floor(i / 4)]);

test("closeGaps leaves an even layout alone", () => {
  expect(closeGaps(grid)).toEqual(grid);
});

test("closeGaps pulls in several far nodes and keeps their order", () => {
  const out = closeGaps([...grid, [100, 1], [300, 2]]);
  expect(out.slice(0, 16)).toEqual(grid);
  expect(out[16][0]).toBeGreaterThan(3);
  expect(out[17][0]).toBeGreaterThan(out[16][0]);
  expect(out[17][0]).toBeLessThan(10);
});

test("fit keeps the aspect and stays in the box", () => {
  expect(fit([[0, 0], [2, 1]], { x: 0, y: 0, w: 100, h: 100 })).toEqual([[0, 25], [100, 75]]);
});

test("spread separates nodes, even ones at the same spot", () => {
  const out = spread([[0, 0], [0, 0], [3, 0]], 10);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < i; j++) expect(Math.hypot(out[i][0] - out[j][0], out[i][1] - out[j][1])).toBeGreaterThan(9.8);
});

test("placeLabels avoids links, and drops a label with no free side", () => {
  const [a] = placeLabels([[0, 0], [100, 0]], [[0, 1]], [40, 40], 8, 16);
  expect(a![0]).toBeLessThan(0);
  const ring: XY[] = [[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20], [18, 18], [-18, 18], [18, -18], [-18, -18]];
  expect(placeLabels(ring, [], ring.map(() => 40), 8, 16)[0]).toBeNull();
});
