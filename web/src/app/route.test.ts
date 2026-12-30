import { expect, test } from "vitest";
import type { AlgorithmInfo } from "../pkg/netavail_wasm";
import { complete, plan } from "./route";

const algo = (kind: string, id: string, input?: string) => ({ kind, id, input }) as unknown as AlgorithmInfo;
const list = [
  algo("paths", "dfs"),
  algo("cuts", "decision_tree"),
  algo("cuts", "shannon"),
  algo("availability", "cut_disjoint", "cuts"),
  algo("availability", "path_sdp", "paths"),
];

test("starts with DFS and SDP", () => {
  expect(plan(list, complete(list, {}))).toEqual({ paths: "dfs", availability: "path_sdp" });
});

test("an algorithm that takes cut sets brings a cut algorithm along", () => {
  const choice = complete(list, { availability: "cut_disjoint", cuts: "shannon" });
  expect(plan(list, choice)).toEqual({ paths: "dfs", cuts: "shannon", availability: "cut_disjoint" });
});

test("the route ends at its goal", () => {
  expect(plan(list, complete(list, { goal: "paths" }))).toEqual({ paths: "dfs" });
  expect(plan(list, complete(list, { goal: "cuts" }))).toEqual({ paths: "dfs", cuts: "decision_tree" });
});

test("a saved algorithm that no longer exists is replaced", () => {
  expect(complete(list, { availability: "gone", cuts: "gone" })).toMatchObject({
    availability: "path_sdp",
    cuts: "decision_tree",
  });
});
