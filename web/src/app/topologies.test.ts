import { expect, test } from "vitest";
import list from "../../public/topologies/index.json";
import { linksOf, placesOf, xyOf, type TopologyFile } from "./topologies";

const files = import.meta.glob<TopologyFile>("../../public/topologies/*.json", { eager: true, import: "default" });
const open = (name: string) => files[`../../public/topologies/${name}.json`];

test.each(list)("$name has a place for every node, and links between them", ({ name, nodes, edges }) => {
  const file = open(name);
  expect(xyOf(file).length).toBe(nodes);
  expect(xyOf(file).flat().every(Number.isFinite)).toBe(true);

  const links = linksOf(file);
  expect(links.length).toBe(edges);
  expect(links.flat().every((n) => n >= 0 && n < nodes)).toBe(true);
});

test.each(list)("the names in $name are all different", ({ name, nodes }) => {
  const names = placesOf(open(name));
  if (names) expect(new Set(names).size).toBe(nodes);
});

test("names come from the labels, and numbers are no names", () => {
  expect(placesOf(open("Germany_17"))?.[0]).toBe("Berlin");
  expect(placesOf(open("Norway"))).toBeUndefined();
});

test("north is up", () => {
  const [berlin, , , , munich] = xyOf(open("Germany_17"));
  expect(berlin[1]).toBeLessThan(munich[1]);
});
