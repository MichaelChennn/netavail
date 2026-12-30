import { beforeEach, expect, test, vi } from "vitest";

const saved = new Map<string, string>();
let settings: typeof import("./settings");
/// As if the page was opened anew
const reopen = async () => {
  vi.resetModules();
  settings = await import("./settings");
};
beforeEach(async () => {
  saved.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => saved.set(k, v),
    removeItem: (k: string) => saved.delete(k),
  });
  await reopen();
});

test("a value comes back on the next visit, and is gone once it is cleared", async () => {
  expect(settings.names.get()).toBeUndefined();
  settings.names.set(false);
  await reopen();
  expect(settings.names.get()).toBe(false);
  settings.names.set();
  await reopen();
  expect(settings.names.get()).toBeUndefined();
});

test.each(["not json", '"yes"', "null"])("%s is not a flag", (text) => {
  saved.set("netavail.names", text);
  expect(settings.names.get()).toBeUndefined();
});

test("moved nodes must be as many as the topology has", async () => {
  settings.moved("Spain", 2).set([[0, 1], [2, 3]]);
  await reopen();
  expect(settings.moved("Spain", 2).get()).toEqual([[0, 1], [2, 3]]);
  await reopen();
  expect(settings.moved("Spain", 3).get()).toBeUndefined();
  saved.set("netavail.moved.Spain", '[[0, 1], [2, "x"]]');
  await reopen();
  expect(settings.moved("Spain", 2).get()).toBeUndefined();
});

test("without localStorage a value lasts as long as the page", async () => {
  const no = () => {
    throw new Error("denied");
  };
  vi.stubGlobal("localStorage", { getItem: no, setItem: no, removeItem: no });
  settings.names.set(true);
  expect(settings.names.get()).toBe(true);
  await reopen();
  expect(settings.names.get()).toBeUndefined();
});
