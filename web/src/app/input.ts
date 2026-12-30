// What a run takes besides the algorithms: the pair and the p's.

/// Both ends: that pair. Neither: all pairs. Only `from`: the user is still choosing.
export type Pair = { from?: number; to?: number };

/// Clicking nodes on the map: the first is the start, the second the end, a third starts over.
/// Clicking the start again takes it back.
export function clickNode(pair: Pair, n: number): Pair {
  if (pair.from === undefined || pair.to !== undefined) return { from: n };
  return pair.from === n ? {} : { from: pair.from, to: n };
}

/// Choosing one end in the menu keeps the other, unless both would be the same node.
export function setEnd(pair: Pair, end: "from" | "to", n: number): Pair {
  if (end === "from") return { from: n, ...(pair.to !== undefined && pair.to !== n && { to: pair.to }) };
  // An end without a start is not a pair yet, so it becomes the start
  if (pair.from === undefined || pair.from === n) return { from: n };
  return { from: pair.from, to: n };
}

/// Drops nodes that a topology does not have.
export function validPair(pair: Pair, nodes: number): Pair {
  const ok = (n?: number) => Number.isInteger(n) && n! >= 0 && n! < nodes;
  if (!ok(pair.from)) return {};
  return ok(pair.to) && pair.to !== pair.from ? { from: pair.from, to: pair.to } : { from: pair.from };
}

/// A probability typed by the user, or null. A comma works as the decimal point.
export function parseP(text: string): number | null {
  const t = text.trim().replace(",", ".");
  const p = Number(t);
  return t !== "" && p >= 0 && p <= 1 ? p : null;
}
