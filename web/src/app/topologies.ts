// The built-in topologies: their files, and where their nodes are.
import { closeGaps, type Link, type XY } from "./layout";
import placeData from "./places.json";

type Entry = { file: string; name: string; nodes: number; edges: number };
export type TopologyFile = { nodes: { id: string; prob?: number }[]; edges: { source: string; target: string; prob?: number }[] };
export type Topology = Entry & {
  /// y points down; nodes far from the rest are pulled in.
  xy: XY[];
  /// Place names, where they are known
  places?: string[];
  links: Link[];
  /// The file as the engine reads it
  raw: TopologyFile;
};

/// The original datasets' coordinates and place names. The x/y in public/topologies are a
/// random spring layout (#26).
export const PLACES = placeData as unknown as Record<string, { xy: XY[]; names?: string[] }>;

/// Links as the numbers of their ends.
export function linksOf({ nodes, edges }: TopologyFile): Link[] {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  return edges.map((e) => [index.get(e.source)!, index.get(e.target)!]);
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
    const { xy, names } = PLACES[name];
    return { file, name, nodes, edges, xy: closeGaps(xy), places: names, links: linksOf(raw), raw };
  });
  return (await Promise.all(all)).sort((a, b) => a.nodes - b.nodes || a.edges - b.edges);
}
