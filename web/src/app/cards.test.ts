import { expect, test } from "vitest";
import { CARDS, LINKS } from "./cards";

const subsets = ["1", "2", "3", "4"].reduce<string[]>((all, n) => [...all, ...all.map((s) => s + n)], [""]);
/// Whether S still reaches T without the nodes in `out`.
function connected(out: string) {
  const seen = new Set(["S"]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [a, b] of [...LINKS, ...LINKS.map((l) => l[1] + l[0])])
      if (seen.has(a) && !seen.has(b) && !out.includes(b)) grew = !!seen.add(b);
  }
  return seen.has("T");
}
const minimal = subsets.filter((s) => !connected(s) && [...s].every((n) => connected(s.replace(n, ""))));
const last = (id: string) => CARDS[id].frames.at(-1)!;

test("every cut algorithm ends with the minimal cut sets", () => {
  expect(minimal.sort()).toEqual(["12", "14", "34"]);
  for (const id of ["decision_tree", "shannon", "path_product", "combination", "combination_bits"])
    expect(last(id).board![0].map((c) => c.replace(/[+ ]/g, "")).sort()).toEqual(minimal);
});

test("a tick stands at real cuts and open ways only, and trails follow links", () => {
  const link = (a: string, b: string) => LINKS.includes(a + b) || LINKS.includes(b + a);
  for (const { frames } of Object.values(CARDS))
    for (const { trail = "", out = "", also, good } of frames) {
      for (let i = 1; i < trail.length; i++) expect(link(trail[i - 1], trail[i])).toBe(true);
      if (good && out && !trail) expect(connected(out)).toBe(false);
      if (trail && out) expect(connected(out) && ![...out].some((n) => trail.includes(n))).toBe(true);
      expect(also && [...also].some((n) => out.includes(n))).toBeFalsy();
    }
});

test("the availability algorithms agree", () => {
  const p = 0.9;
  const all = subsets.filter((s) => connected(s)).reduce((sum, s) => sum + (1 - p) ** s.length * p ** (4 - s.length), 0) * p * p;
  expect(all.toFixed(4)).toBe("0.7873");
  for (const id of ["path_disjoint", "path_sdp"]) {
    expect(last(id).text).toContain("0.7873");
    expect(last(id).board!.reduce((sum, r) => sum + Number(r[1]), 0)).toBeCloseTo(all, 3);
  }
  expect(last("cut_disjoint").board![0][1]).toBe("+0.7873");
});
