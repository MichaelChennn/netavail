// The engine in its Workers, away from what is on the screen: runs one after the other, and
// the sets of a pair whenever somebody wants to see them.
import type { PlanSpec } from "../pkg/netavail_wasm";
import { Cancelled, Pool, type Pair as Nodes, type Port } from "../pool";
import type { Report, Run } from "./runs";
import type { Sets } from "./sets";
import { createTasks, type Task, type TaskHost } from "./tasks";

export type EngineHost = Omit<TaskHost, "computed"> & {
  /// The file of a topology
  json(topology: string): string;
  /// The sets of a run were computed again, or that was stopped and they are not `there`.
  redone(run: Run, there: boolean): void;
};

/// Sets under way in the background
export type Redo = { run: Run; since: number; stop(): void };

/// The sets of this many pairs stay on the page: the next runs may push them out of the Workers.
const KEPT = 20;

/// ?workers=N, at most 32; else one per core but one, at most 8.
export function threads() {
  const asked = Number(new URLSearchParams(location.search).get("workers"));
  return asked >= 1 ? Math.min(Math.floor(asked), 32) : Math.min(Math.max((navigator.hardwareConcurrency || 2) - 1, 1), 8);
}

export const spawn = () => new Worker(new URL("../worker.ts", import.meta.url), { type: "module" });

/// Work in turn: what one call does to a pool must not get into another's.
function turns() {
  let last: Promise<unknown> = Promise.resolve();
  return function alone<T>(work: () => Promise<T>): Promise<T> {
    const now = last.then(work);
    last = now.catch(() => {});
    return now;
  };
}

/// What makes the sets of a run; its availability does not matter for them.
const setsPlan = ({ plan: { paths, cuts } }: Run): PlanSpec => ({ paths, ...(cuts && { cuts }) });

async function read(pool: Pool, plan: PlanSpec, [src, dst]: Nodes, links: boolean): Promise<Sets | undefined> {
  const { sets: paths } = await pool.sets(plan, src, dst, "paths", links);
  const cuts = plan.cuts ? (await pool.sets(plan, src, dst, "cuts", links)).sets : undefined;
  return paths && (!plan.cuts || cuts) ? { paths, cuts } : undefined;
}

/// The pool has the topology open.
async function compute(pool: Pool, run: Run, pair: Nodes): Promise<Sets | undefined> {
  let error: string | undefined;
  await pool.runPairs({ plan: setsPlan(run), probs: [], ...(run.links && { linkProb: 1 }) }, [pair], (r) => (error = r.error));
  if (error) throw new Error(error);
  return read(pool, setsPlan(run), pair, run.links);
}

export function createEngine(pool: Pool, spawn: () => Port, host: EngineHost) {
  const alone = turns();
  const keyOf = (id: number, [src, dst]: Nodes) => `${id}:${src}-${dst}`;

  const kept = new Map<string, Sets>();
  function keep(key: string, sets: Sets) {
    kept.delete(key);
    kept.set(key, sets);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  }

  const tasks = createTasks(pool, alone, {
    ...host,
    async computed({ id, plan, links, job: { pairs } }: Task) {
      if (pairs.length > 1) return;
      // Without them the run is still good: they can be computed again
      const sets = await read(pool, plan, pairs[0], links).catch(() => undefined);
      if (sets) keep(keyOf(id, pairs[0]), sets);
    },
  });

  // ---- The sets of one pair: from the page, from a Worker that still has them, or anew in a
  // Worker of their own, as a run may keep all others busy for minutes ----

  let side: Pool | undefined;
  const aloneInSide = turns();
  let asking = 0;
  let computing = false;

  /// Nothing when they are gone and `anew` is not set.
  async function sets(run: Run, { src, dst }: Report, anew: boolean): Promise<Sets | undefined> {
    const pair: Nodes = [src, dst];
    const key = keyOf(run.id, pair);
    const mine = ++asking;
    const going = redos.get(key);
    if (going) return going.sets;
    const json = host.json(run.topology);
    const stillAsked = () => {
      if (mine !== asking) throw new Cancelled("cancelled");
    };
    const look = async (from: Pool) => {
      stillAsked();
      await from.open(json);
      return read(from, setsPlan(run), pair, run.links);
    };
    const near = kept.get(key) ?? (tasks.idle() ? await alone(() => look(pool)) : undefined);
    if (near) return near;
    const own = (side ??= new Pool(spawn, 1));
    return aloneInSide(async () => {
      const had = await look(own);
      if (had || !anew) return had;
      stillAsked();
      computing = true;
      return compute(own, run, pair).finally(() => (computing = false));
    });
  }

  /// Whoever still waits gets Cancelled, or an answer that comes too late.
  function stopSets() {
    asking++;
    if (computing) side?.cancel();
  }

  // ---- Those that take long go on in the background, each in a Worker of its own ----

  const redos = new Map<string, Redo & { sets: Promise<Sets | undefined> }>();

  function redo(run: Run, { src, dst }: Report): Promise<Sets | undefined> {
    const pair: Nodes = [src, dst];
    const key = keyOf(run.id, pair);
    let port!: Port;
    let stop!: () => void;
    const stopped = new Promise<never>((_, reject) => (stop = () => reject(new Cancelled("cancelled"))));
    const own = new Pool(() => (port = spawn()), 1);
    const work = async () => {
      await own.open(host.json(run.topology));
      const sets = await compute(own, run, pair);
      if (sets) keep(key, sets);
      return sets;
    };
    const sets = Promise.race([work(), stopped]).finally(() => {
      port.terminate();
      redos.delete(key);
      host.redone(run, kept.has(key));
    });
    sets.catch(() => {}); // Nobody may be looking any more
    redos.set(key, { run, since: performance.now(), stop, sets });
    host.listed();
    return sets;
  }

  return {
    tasks,
    sets,
    stopSets,
    redo,
    /// The one under way for a run, or for one pair of it.
    redoing: (run: Run, report?: Report): Redo | undefined =>
      report ? redos.get(keyOf(run.id, [report.src, report.dst])) : [...redos.values()].find((r) => r.run.id === run.id),
  };
}
