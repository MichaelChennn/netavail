import { expect, test } from "vitest";
import list from "../../public/topologies/index.json";
import { linksOf, PLACES, type TopologyFile } from "./topologies";

const files = import.meta.glob<TopologyFile>("../../public/topologies/*.json", { eager: true, import: "default" });

test.each(list)("$name has a place for every node, and links between them", ({ name, file, nodes, edges }) => {
  const { xy, names } = PLACES[name];
  expect(xy.length).toBe(nodes);
  if (names) expect(names.length).toBe(nodes);

  const links = linksOf(files[`../../public/topologies/${file}`]);
  expect(links.length).toBe(edges);
  expect(links.flat().every((n) => n >= 0 && n < nodes)).toBe(true);
});
