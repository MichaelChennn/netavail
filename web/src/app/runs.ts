// A run that is over: what it was asked, and what came out. The sets are not
// kept, only how many there were; they are computed again when somebody wants to see them.
import type { PairReport, PlanSpec, SetKind } from "../pkg/netavail_wasm";
import type { Pair } from "./input";
import type { Own, Probs } from "./probs";
import type { Choice, Kind } from "./route";
import { availabilityText, stepTimes, type Step } from "./sets";

/// One pair of a run; `ms` goes with the run's steps, and is missing for a step from the cache.
export type Report = { src: number; dst: number; availability?: number; counts: Partial<Record<SetKind, number>>; ms: (number | undefined)[] };
/// `links`: links could fail too. `total`: the pairs asked for; a stopped run has fewer reports.
export type Asked = { topology: string; pair: Pair; choice: Choice; plan: PlanSpec; probs: Probs; own: Own; links: boolean; steps: { kind: Kind; name: string }[]; total: number };
/// `unseen`: it ended while something else was on show. `error`: why some pairs are missing.
export type Run = Asked & { id: number; ms: number; reports: Report[]; unseen?: boolean; error?: string };

/// Two runs with the same key compute the same.
export const keyOf = ({ topology, pair, plan, probs, own }: Asked) =>
  JSON.stringify([topology, pair.from, pair.to, plan.paths, plan.cuts, plan.availability, plan.availability && [probs.node, probs.link, own]]);

export const reportOf = (r: PairReport, steps: Asked["steps"]): Report => {
  const times = stepTimes(r.times);
  return {
    src: r.src,
    dst: r.dst,
    availability: r.availability[0],
    counts: { paths: r.paths, ...(r.cuts !== undefined && { cuts: r.cuts }) },
    ms: steps.map((s) => times[s.kind]),
  };
};

export const isAll = (run: Run) => run.pair.from === undefined;
export const stepsOf = (run: Run, r: Report): Step[] => run.steps.map(({ name }, i) => ({ name, ms: r.ms[i] }));
/// The steps that some pairs had in the cache, and how many pairs those are.
export const cachedSteps = (run: Run) =>
  run.steps.map(({ name }, i) => ({ name, pairs: run.reports.filter((r) => r.ms[i] === undefined).length })).filter((s) => s.pairs);
export const took = (r: Report) => r.ms.reduce<number>((sum, ms) => sum + (ms ?? 0), 0);
/// Every kind of set the run went through
export const kindsOf = (run: Run): SetKind[] => (run.plan.cuts ? ["paths", "cuts"] : ["paths"]);
export const find = (run: Run, a: number, b: number) =>
  run.reports.find((r) => (r.src === a && r.dst === b) || (r.src === b && r.dst === a));

export function weakest(run: Run): Report | undefined {
  const known = run.reports.filter((r) => r.availability !== undefined);
  return known.length ? known.reduce((a, b) => (b.availability! < a.availability! ? b : a)) : undefined;
}

/// Six digits, or as many as it takes not to read 1.
export function brief(a: number): string {
  for (let digits = 6; digits < 15; digits++) if (a === 1 || Number(a.toFixed(digits)) !== 1) return a.toFixed(digits);
  return availabilityText(a);
}

/// 2905, 99999, 0.2M, 2.0M
export const short = (n: number) => (n < 1e5 ? String(n) : `${(n / 1e6).toFixed(1)}M`);
export const countAll = (run: Run, kind: SetKind) => run.reports.reduce((sum, r) => sum + (r.counts[kind] ?? 0), 0);

/// What a pair gave.
export const resultOf = (r: Report, goal: Kind) => (goal === "availability" ? brief(r.availability!) : String(r.counts[goal]));

/// What a run gave, for its line in the list.
export function outcome(run: Run): string {
  const { reports, total, choice } = run;
  if (isAll(run)) return reports.length < total ? `${reports.length}/${total}` : String(total);
  return resultOf(reports[0], choice.goal);
}

/// How long the sets of a pair took: a run that found them in the cache does not know, an
/// earlier one does.
export function costOf(run: Run, report: Report, others: Run[]): number {
  let cost = 0;
  run.steps.forEach(({ kind }, i) => {
    if (kind === "availability") return;
    const same = others.filter((o) => o.links === run.links && o.plan.paths === run.plan.paths && (kind === "paths" || o.plan.cuts === run.plan.cuts));
    const known = same.flatMap((o) => find(o, report.src, report.dst)?.ms[o.steps.findIndex((s) => s.kind === kind)] ?? []);
    cost += report.ms[i] ?? Math.max(0, ...known);
  });
  return cost;
}
