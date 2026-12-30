// The result of one pair, and what of the map belongs to a set.
import type { SetKind, StageTimes } from "../pkg/netavail_wasm";
import type { Kind } from "./route";

/// A step without `ms` came from the cache.
export type Step = { name: string; ms?: number };
export type Sets = Partial<Record<SetKind, number[][]>>;

/// The rows a panel opens with: those of the longer list, up to a limit.
export const rowsShown = (counts: number[], most: number) => Math.min(Math.max(...counts, 1), most);

/// The smallest sets first; those of one size stay in the engine's order.
export const bySize = (sets: number[][]) => [...sets].sort((a, b) => a.length - b.length);

/// The nodes and links a set takes up. Members from `n` on are links. A path also takes the
/// links between its nodes.
export function members(kind: SetKind, set: number[], n: number, links: [number, number][]) {
  const nodes = new Set(set.filter((m) => m < n));
  const on = new Set(set.filter((m) => m >= n).map((m) => m - n));
  if (kind === "paths") {
    const walk = [...nodes];
    links.forEach(([a, b], i) => {
      const [x, y] = [walk.indexOf(a), walk.indexOf(b)];
      if (x >= 0 && y >= 0 && Math.abs(x - y) === 1) on.add(i);
    });
  }
  return { nodes, links: on };
}

/// Nine digits, or as many as it takes not to read 1.
export function availabilityText(a: number): string {
  const text = a.toFixed(9);
  return a < 1 && Number(text) === 1 ? a.toFixed(15) : text;
}

/// How long each step took; a step without a time came from the cache.
export function stepTimes(t: StageTimes): Record<Kind, number | undefined> {
  const last = t.prepare_ms === undefined && t.evaluate_ms === undefined ? undefined : (t.prepare_ms ?? 0) + (t.evaluate_ms ?? 0);
  return { paths: t.paths_ms, cuts: t.cuts_ms, availability: last };
}
