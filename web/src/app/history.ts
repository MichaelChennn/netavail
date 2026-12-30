// The runs that are over, those of earlier visits too. They are kept in IndexedDB; without it (a
// private window, a full disk) they last as long as the page.
import { keyOf, type Run } from "./runs";

/// Of each topology the newest are kept
export const KEEP = 20;
/// A deleted run can be taken back for this long
export const UNDO_MS = 6000;

export type Store = {
  /// From old to new
  load(topology: string): Promise<Run[]>;
  save(run: Run): Promise<void>;
  drop(ids: number[]): Promise<void>;
};

/// `changed`: a run came or went on its own, not by a call from the page.
export function createHistory(store: Store, changed: () => void) {
  const runs = new Map<string, Run[]>();
  /// The runs of a topology are read when it is first opened
  const recalled = new Map<string, Promise<void>>();
  const leaving = new Map<Run, { since: number; timer: ReturnType<typeof setTimeout>; wasShown: boolean }>();

  const of = (topology: string) => runs.get(topology) ?? [];

  function trim(topology: string) {
    const all = of(topology);
    const extra = all.slice(0, Math.max(0, all.length - KEEP));
    if (!extra.length) return;
    runs.set(topology, all.slice(extra.length));
    store.drop(extra.map((r) => r.id));
  }

  async function read(topology: string) {
    const old = await store.load(topology);
    if (!old.length) return;
    const here = of(topology);
    runs.set(topology, [...old.filter((o) => !here.some((r) => r.id === o.id)), ...here]);
    trim(topology);
    changed();
  }

  return {
    /// From old to new
    of,
    recall(topology: string): Promise<void> {
      if (!recalled.has(topology)) recalled.set(topology, read(topology));
      return recalled.get(topology)!;
    },
    add(run: Run) {
      runs.set(run.topology, [...of(run.topology), run]);
      store.save(run);
      // Before the older ones are read, nobody knows how many there are
      recalled.get(run.topology)?.then(() => trim(run.topology));
    },
    save: store.save,
    /// The newest run with this key that has every pair
    same(key: string): Run | undefined {
      const good = (r: Run) => !r.error && r.reports.length === r.total && !leaving.has(r) && keyOf(r) === key;
      return [...runs.values()].flat().filter(good).at(-1);
    },
    /// It stays in the list for a while, so that it can be taken back.
    remove(run: Run, wasShown: boolean) {
      const timer = setTimeout(() => {
        leaving.delete(run);
        runs.set(run.topology, of(run.topology).filter((r) => r !== run));
        store.drop([run.id]);
        changed();
      }, UNDO_MS);
      leaving.set(run, { since: performance.now(), timer, wasShown });
      changed();
    },
    /// Tells whether it was on show.
    takeBack(run: Run): boolean {
      const it = leaving.get(run);
      if (!it) return false;
      clearTimeout(it.timer);
      leaving.delete(run);
      changed();
      return it.wasShown;
    },
    leaving: (run: Run): number | undefined => leaving.get(run)?.since,
  };
}

// ---- IndexedDB ----

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let base: Promise<IDBDatabase> | undefined;
function open() {
  const request = indexedDB.open("netavail", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("runs", { keyPath: "id" }).createIndex("topology", "topology");
  return done(request);
}

const table = async (mode: IDBTransactionMode) => (await (base ??= open())).transaction("runs", mode).objectStore("runs");
const quietly = (what: Promise<unknown>) => what.then(() => {}, (e) => console.warn("Runs are not saved:", e));

export const stored: Store = {
  async load(topology) {
    try {
      return await done<Run[]>((await table("readonly")).index("topology").getAll(topology));
    } catch (e) {
      console.warn("No saved runs:", e);
      return [];
    }
  },
  save: (run) => quietly(table("readwrite").then((t) => done(t.put(run)))),
  drop: (ids) => quietly(table("readwrite").then((t) => Promise.all(ids.map((id) => done(t.delete(id)))))),
};
