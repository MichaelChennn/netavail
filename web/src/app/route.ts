// Which algorithms run, in what order, and what comes out.
import type { AlgorithmInfo, PlanSpec } from "../pkg/netavail_wasm";

export type Kind = "paths" | "cuts" | "availability";
export const KINDS: Kind[] = ["paths", "cuts", "availability"];
export const RESULTS: Record<Kind, string> = { paths: "Minimal path sets", cuts: "Minimal cut sets", availability: "Availability" };

/// What to compute, and the algorithm picked for each kind, also for kinds the route skips.
export type Choice = { goal: Kind } & Record<Kind, string>;

const of = (list: AlgorithmInfo[], kind: Kind) => list.filter((a) => a.kind === kind);

/// Fills whatever is missing or no longer exists. Availability starts with SDP, the others
/// with the engine's first.
export function complete(list: AlgorithmInfo[], saved: Partial<Choice>): Choice {
  const pick = (kind: Kind, first?: string) => {
    const ids = of(list, kind).map((a) => a.id);
    return [saved[kind], first].find((id) => id !== undefined && ids.includes(id)) ?? ids[0];
  };
  return {
    goal: KINDS.find((k) => k === saved.goal) ?? "availability",
    paths: pick("paths"),
    cuts: pick("cuts"),
    availability: pick("availability", "path_sdp"),
  };
}

/// The kinds the route stops at. Cut sets are made from path sets, so paths always come first.
export function stops(list: AlgorithmInfo[], choice: Choice): Kind[] {
  if (choice.goal === "paths") return ["paths"];
  if (choice.goal === "cuts") return ["paths", "cuts"];
  const last = list.find((a) => a.kind === "availability" && a.id === choice.availability);
  return last?.input === "cuts" ? KINDS : ["paths", "availability"];
}

/// The plan the engine runs for this choice.
export function plan(list: AlgorithmInfo[], choice: Choice): PlanSpec {
  const on = stops(list, choice);
  return {
    paths: choice.paths,
    ...(on.includes("cuts") && { cuts: choice.cuts }),
    ...(on.includes("availability") && { availability: choice.availability }),
  };
}
