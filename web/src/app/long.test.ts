import { expect, test } from "vitest";
import { isLong } from "./long";

const SDP = { paths: "dfs", availability: "path_sdp" };
const CUTS = { paths: "dfs", cuts: "decision_tree" };
const long = (topology: string, plan: object, total: number, links = false) => isLong({ topology, plan: plan as typeof SDP, total, links });

test("a run is long by what was measured", () => {
  expect(long("Germany_50", CUTS, 1)).toBe(true);
  expect(long("Germany_50", SDP, 1)).toBe(false);
  expect(long("Germany_50", SDP, 1225)).toBe(true);
  expect(long("Germany_50", { paths: "dfs" }, 1225)).toBe(false);
  expect(long("pioro40", CUTS, 1)).toBe(false);
  expect(long("zib54", CUTS, 1431)).toBe(false);
  expect(long("ta2", CUTS, 2080)).toBe(true);
  expect(long("ta2", CUTS, 1)).toBe(false);
  expect(long("ta2", SDP, 2080)).toBe(false);
  expect(long("brain", CUTS, 12880)).toBe(false);
});

test("links that fail make small ones long too", () => {
  expect(long("dfn-bwin", SDP, 1, true)).toBe(true);
  expect(long("Germany_17", SDP, 136, true)).toBe(false);
  expect(long("Germany_17", { ...CUTS, availability: "cut_disjoint" }, 136, true)).toBe(true);
});
