// The engine in its Workers, away from what is on the screen.
import { Pool } from "../pool";

/// ?workers=N, at most 32; else one per core but one, at most 8.
function workers() {
  const asked = Number(new URLSearchParams(location.search).get("workers"));
  return asked >= 1 ? Math.min(Math.floor(asked), 32) : Math.min(Math.max((navigator.hardwareConcurrency || 2) - 1, 1), 8);
}

const spawn = () => new Worker(new URL("../worker.ts", import.meta.url), { type: "module" });

export function createEngine() {
  const pool = new Pool(spawn, workers());
  return {
    algorithms: async () => (await pool.algorithms()).algorithms,
  };
}
