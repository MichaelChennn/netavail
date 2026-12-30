import { expect, test } from "vitest";
import { clock, duration } from "./time";

test("durations", () => {
  const text = (ms: number[], fine: boolean) => ms.map((t) => duration(t, fine));
  expect(text([0.01, 0.2, 13, 213, 12340, 59960, 125000], false)).toEqual(["<0.1 ms", "0.2 ms", "13 ms", "0.21 s", "12.3 s", "1:00", "2:05"]);
  expect(text([0, 0.005, 0.0349999, 0.9999, 1.4], true)).toEqual(["<5 µs", "5 µs", "35 µs", "1.0 ms", "1.4 ms"]);
});

test("a clock counts whole seconds", () => {
  expect([0, 7999, 125000].map(clock)).toEqual(["0:00", "0:07", "2:05"]);
});
