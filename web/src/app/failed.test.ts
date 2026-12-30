import { expect, test } from "vitest";
import { advice } from "./failed";

const run = (more: object) =>
  ({ topology: "dfn-bwin", pair: { from: 0, to: 9 }, choice: { goal: "availability" }, plan: { paths: "dfs", availability: "path_sdp" }, probs: { node: 0.99, link: 0.9 }, own: { node: {}, link: {} }, links: true, error: "more than 100000 sets; raise the limit", ...more }) as unknown as Parameters<typeof advice>[0];
const ids = Array.from({ length: 10 }, (_, i) => `n${i}`);
const icons = (more: object) => advice(run(more), ids).tips.map((t) => t.icon);

test("the command makes the same run", () => {
  expect(advice(run({}), ids).command).toBe("netavail avail dfn-bwin n0 n9 --algo path_sdp --p 0.99 --link-prob 0.9");
  expect(advice(run({ choice: { goal: "cuts" }, plan: { paths: "dfs", cuts: "shannon" }, links: false, pair: {} }), ids).command).toBe("netavail cuts dfn-bwin --algo shannon");
});

test("only what helps this run is advised", () => {
  expect(icons({})).toEqual(["link", "terminal"]);
  expect(icons({ links: false })).toEqual(["terminal"]);
  expect(icons({ links: false, plan: { paths: "dfs", cuts: "shannon", availability: "cut_disjoint" } })).toEqual(["availability", "terminal"]);
  expect(icons({ own: { node: { 1: 0.5 }, link: {} } })).toContain("table");
});

test("an unknown error is told as it is", () => {
  const told = advice(run({ error: "unreachable" }), ids);
  expect([told.why, told.command]).toEqual(["unreachable", undefined]);
});
