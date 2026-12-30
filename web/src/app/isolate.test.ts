import { afterEach, expect, test, vi } from "vitest";
import sw from "../../public/sw.js?raw";
import { isolate, type Env } from "./isolate";

afterEach(() => void vi.useRealTimers());

/// A tab: its session storage lasts over reloads
function tab(over: Partial<Env> = {}) {
  const kept = new Map<string, string>();
  const session = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  const reload = vi.fn();
  const register = vi.fn(async () => {});
  const env: Env = { isolated: false, workers: { register, ready: Promise.resolve() }, session: () => session, reload, ...over };
  return { env, reload, register };
}

test("the first visit loads the page once more", async () => {
  const { env, reload, register } = tab();
  expect(await isolate(env)).toBe(true);
  expect(register).toHaveBeenCalledWith(expect.stringMatching(/\/sw\.js$/));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(await isolate({ ...env, isolated: true })).toBe(false);
  // A forced reload goes past the Service Worker: load once more again
  expect(await isolate(env)).toBe(true);
});

test("a reload that did not help is not repeated", async () => {
  const { env, reload } = tab();
  await isolate(env);
  expect(await isolate(env)).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});

test("a later load tries again, though the mark was never removed", async () => {
  vi.useFakeTimers();
  const { env, reload } = tab();
  await isolate(env);
  vi.advanceTimersByTime(10_000);
  expect(await isolate(env)).toBe(true);
  expect(reload).toHaveBeenCalledTimes(2);
});

test("without a Service Worker the page goes on", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const blocked = () => { throw new Error("blocked"); };
  for (const over of [{ workers: undefined }, { workers: { register: async () => blocked(), ready: Promise.resolve() } }, { session: blocked }]) {
    const { env, reload } = tab(over);
    expect(await isolate(env)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  }
});

test("a Service Worker that never starts is not waited for long", async () => {
  vi.useFakeTimers();
  const { env, reload } = tab({ workers: { register: async () => {}, ready: new Promise(() => {}) } });
  const going = isolate(env);
  await vi.advanceTimersByTimeAsync(3000);
  expect(await going).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});

const SITE = "https://example.org/netavail/";

/// What sw.js answers to a request; undefined when it leaves it to the browser
async function answer(url: string, request: { mode?: string; destination?: string }, response = new Response("x", { headers: { "Content-Type": "text/html" } })) {
  let listener!: (e: unknown) => void;
  const self = { registration: { scope: SITE }, location: new URL(`${SITE}sw.js`), addEventListener: (type: string, f: typeof listener) => type === "fetch" && (listener = f) };
  new Function("self", "fetch", sw)(self, async () => response);
  let given: Promise<Response> | undefined;
  listener({ request: { url, ...request }, respondWith: (r: Promise<Response>) => (given = r) });
  return given;
}
const page = { mode: "navigate", destination: "document" };

test("the page and its Workers get the headers and keep their own", async () => {
  for (const [url, request] of [[SITE, page], [`${SITE}?a#b`, page], [`${SITE}index.html`, page], [`${SITE}assets/worker.js`, { destination: "worker" }]] as const) {
    const { headers } = (await answer(url, request))!;
    expect(headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(headers.get("Cross-Origin-Embedder-Policy")).toBe("require-corp");
    expect(headers.get("Content-Type")).toBe("text/html");
  }
});

test("the docs, the scripts and the topologies are left alone", async () => {
  for (const url of [`${SITE}docs/`, `${SITE}docs/cli.html`, `${SITE}install.sh`]) expect(await answer(url, page)).toBeUndefined();
  expect(await answer(`${SITE}topologies/a.json`, { mode: "cors", destination: "" })).toBeUndefined();
});

test("an error page is passed on as it is", async () => {
  const lost = new Response("x", { status: 404 });
  expect(await answer(`${SITE}none.html`, page, lost)).toBe(lost);
});
