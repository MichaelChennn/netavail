// What the engine gets for a run, made from everything chosen on the line.
import type { PlanSpec } from "../pkg/netavail_wasm";
import type { Pair as Nodes, RunArgs } from "../pool";
import type { Pair } from "./input";
import type { Own, Probs } from "./probs";

export type Topology = { nodes: { prob?: number }[]; edges: { prob?: number }[] };
export type Job = { json: string; args: RunArgs; pairs: Nodes[] };

/// Nothing to run while only the start is chosen. The p's go into the topology, each node and
/// link with its own; links that never fail stay out of the graph, which keeps the sets small.
export function job(topology: Topology, plan: PlanSpec, pair: Pair, probs: Probs, own: Own): Job | undefined {
  const n = topology.nodes.length;
  const pairs: Nodes[] = [];
  if (pair.from === undefined) for (let s = 0; s < n; s++) for (let d = s + 1; d < n; d++) pairs.push([s, d]);
  else if (pair.to !== undefined) pairs.push([pair.from, pair.to]);
  else return undefined;
  const nodes = topology.nodes.map((node, i) => ({ ...node, prob: own.node[i] ?? probs.node }));
  const edges = topology.edges.map((edge, i) => ({ ...edge, prob: own.link[i] ?? probs.link }));
  const fails = plan.availability !== undefined && edges.some((e) => e.prob !== 1);
  return {
    json: JSON.stringify({ ...topology, nodes, edges }),
    args: { plan, probs: ["file"], ...(fails && { linkProb: "file" as const }) },
    pairs,
  };
}
