import { expect, test } from "vitest";
import type { Report } from "./runs";
import { color, darkness } from "./shades";

const report = (availability: number, paths: number): Report => ({ src: 0, dst: 1, availability, counts: { paths }, ms: [] });
const [good, half, bad] = [report(1, 1), report(0.95, 10), report(0.9, 100)];

test("the weakest pair is the darkest", () => {
  const dark = darkness([good, half, bad], "availability");
  expect([dark(good), dark(bad)]).toEqual([0, 1]);
  expect(dark(half)).toBeCloseTo(0.5);
  expect([color(0), color(1)]).toEqual(["rgb(255,241,160)", "rgb(18,18,18)"]);
});

test("numbers of sets go by powers of ten", () => {
  expect(darkness([good, half, bad], "paths")(half)).toBeCloseTo(0.5);
});

test("pairs that are all alike stay light", () => {
  expect(darkness([half, half], "availability")(half)).toBe(0);
});
