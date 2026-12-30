// The colours of the matrix: yellow is strong, black is weak, between the ends
// of a run.
import type { Kind } from "./route";
import type { Report } from "./runs";

const RAMP = [[255, 241, 160], [255, 212, 0], [190, 140, 0], [104, 74, 0], [18, 18, 18]];

/// 0 is the lightest, 1 the darkest.
export function color(k: number): string {
  const x = Math.min(Math.max(k, 0), 1) * (RAMP.length - 1);
  const i = Math.min(Math.floor(x), RAMP.length - 2);
  return `rgb(${RAMP[i].map((v, c) => Math.round(v + (RAMP[i + 1][c] - v) * (x - i))).join()})`;
}

export const valueOf = (of: Kind) => (r: Report) => (of === "availability" ? r.availability! : r.counts[of]!);

/// Low availabilities and many sets are dark. Numbers of sets differ by powers of ten, so they
/// go by their logarithm.
export function darkness(reports: Report[], of: Kind): (r: Report) => number {
  const value = valueOf(of);
  const dark = (r: Report) => (of === "availability" ? -value(r) : Math.log(Math.max(value(r), 1)));
  const all = reports.map(dark);
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  return (r) => (dark(r) - lo) / (hi - lo || 1);
}
