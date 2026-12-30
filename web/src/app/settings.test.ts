import { beforeEach, expect, test, vi } from "vitest";
import * as settings from "./settings";

const saved = new Map<string, string>();
beforeEach(() => {
  saved.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => saved.set(k, v),
    removeItem: (k: string) => saved.delete(k),
  });
});

test("a value comes back, and is gone once it is cleared", () => {
  expect(settings.names.get()).toBeUndefined();
  settings.names.set(false);
  expect(settings.names.get()).toBe(false);
  settings.names.set();
  expect(settings.names.get()).toBeUndefined();
});

test("what does not fit counts as missing", () => {
  saved.set("netavail.names", "not json");
  expect(settings.names.get()).toBeUndefined();
  saved.set("netavail.names", '"yes"');
  expect(settings.names.get()).toBeUndefined();

  const moved = settings.moved("Spain", 2);
  moved.set([[0, 1], [2, 3]]);
  expect(moved.get()).toEqual([[0, 1], [2, 3]]);
  // The topology has got another node since
  expect(settings.moved("Spain", 3).get()).toBeUndefined();
  saved.set("netavail.moved.Spain", '[[0, 1], [2, "x"]]');
  expect(moved.get()).toBeUndefined();
});

test("without localStorage nothing is remembered, and nothing breaks", () => {
  const no = () => {
    throw new Error("denied");
  };
  vi.stubGlobal("localStorage", { getItem: no, setItem: no, removeItem: no });
  settings.names.set(true);
  expect(settings.names.get()).toBeUndefined();
});
