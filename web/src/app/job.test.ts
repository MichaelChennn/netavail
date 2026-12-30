import { expect, test } from "vitest";
import { job } from "./job";

const topology = { nodes: [{}, {}, {}], edges: [{ prob: 0.5 }, {}] };
const plan = { paths: "dfs", availability: "path_sdp" };
const none = { node: {}, link: {} };

test("all pairs, one pair, or nothing yet", () => {
  const pairs = (pair: object) => job(topology, plan, pair, { node: 0.9, link: 1 }, none)?.pairs;
  expect(pairs({})).toEqual([[0, 1], [0, 2], [1, 2]]);
  expect(pairs({ from: 2, to: 0 })).toEqual([[2, 0]]);
  expect(pairs({ from: 2 })).toBeUndefined();
});

test("every node and link carries its p", () => {
  const j = job(topology, plan, {}, { node: 0.9, link: 0.8 }, { node: { 1: 0.5 }, link: { 0: 1 } })!;
  const sent = JSON.parse(j.json);
  expect(sent.nodes.map((n: { prob: number }) => n.prob)).toEqual([0.9, 0.5, 0.9]);
  expect(sent.edges.map((e: { prob: number }) => e.prob)).toEqual([1, 0.8]);
  expect(j.args).toEqual({ plan, probs: ["file"], linkProb: "file" });
});

test("links join in only when one can fail and a p is used", () => {
  const probs = { node: 0.9, link: 1 };
  expect(job(topology, plan, {}, probs, none)!.args.linkProb).toBeUndefined();
  expect(job(topology, plan, {}, probs, { node: {}, link: { 1: 0.9 } })!.args.linkProb).toBe("file");
  expect(job(topology, { paths: "dfs" }, {}, { node: 0.9, link: 0.9 }, none)!.args.linkProb).toBeUndefined();
});
