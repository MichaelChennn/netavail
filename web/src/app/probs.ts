// The p's: one for all nodes, one for all links, and those with their own.
export type Of = "node" | "link";
/// Link p = 1 means links never fail.
export type Probs = Record<Of, number>;
/// Nodes and links with a p of their own, by index.
export type Own = Record<Of, Record<number, number>>;

const valid = (p: unknown): p is number => typeof p === "number" && p >= 0 && p <= 1;

/// Fills in what is missing or not a p.
export function completeProbs(saved: Partial<Probs>): Probs {
  return { node: valid(saved.node) ? saved.node : 0.99, link: valid(saved.link) ? saved.link : 1 };
}

/// Drops what a topology does not have.
export function completeOwn(saved: Partial<Own>, sizes: Record<Of, number>): Own {
  const keep = (of: Of) =>
    Object.fromEntries(Object.entries(saved[of] ?? {}).filter(([i, p]) => Number(i) < sizes[of] && valid(p)));
  return { node: keep("node"), link: keep("link") };
}

/// Without a p, the node or link goes back to the one for all.
export function withOwn(own: Own, of: Of, i: number, p?: number): Own {
  const { [i]: _, ...rest } = own[of];
  return { ...own, [of]: p === undefined ? rest : { ...rest, [i]: p } };
}

export const ownCount = (own: Own, of: Of) => Object.keys(own[of]).length;
