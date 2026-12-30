// The built-in topologies: their files, and where their nodes are.
import { closeGaps, type Link, type XY } from "./layout";

type Entry = { file: string; name: string; nodes: number; edges: number };
export type TopologyFile = { nodes: { id: string; label: string; prob?: number; x: number; y: number }[]; edges: { source: string; target: string; prob?: number }[] };
export type Topology = Entry & {
  /// y points down; nodes far from the rest are pulled in.
  xy: XY[];
  /// The names of the nodes, where the file has more than their numbers
  places?: string[];
  links: Link[];
  /// The file as the engine reads it
  raw: TopologyFile;
};

/// Links as the numbers of their ends.
export function linksOf({ nodes, edges }: TopologyFile): Link[] {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  return edges.map((e) => [index.get(e.source)!, index.get(e.target)!]);
}

export const xyOf = ({ nodes }: TopologyFile) => nodes.map(({ x, y }): XY => [x, y]);

export function placesOf({ nodes }: TopologyFile): string[] | undefined {
  return nodes.some((n) => n.label !== n.id) ? nodes.map((n) => n.label) : undefined;
}

export const numbers = (t: Topology) => t.xy.map((_, i) => String(i).padStart(2, "0"));

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}topologies/${path}`);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

/// The smallest first.
export async function loadTopologies(): Promise<Topology[]> {
  const entries = await get<Entry[]>("index.json");
  const all = entries.map(async ({ file, name, nodes, edges }): Promise<Topology> => {
    const raw = await get<TopologyFile>(encodeURIComponent(file));
    return { file, name, nodes, edges, xy: closeGaps(xyOf(raw)), places: placesOf(raw), links: linksOf(raw), raw };
  });
  return (await Promise.all(all)).sort((a, b) => a.nodes - b.nodes || a.edges - b.edges);
}
