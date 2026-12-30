import { expect, test } from "vitest";
import list from "../../public/topologies/index.json";
import { SOURCES } from "./source";

test("every topology has a source", () => {
  expect(Object.keys(SOURCES).sort()).toEqual(list.map((t) => t.name).sort());
});
