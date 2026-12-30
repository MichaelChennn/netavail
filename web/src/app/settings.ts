// What the page remembers between visits, all of it in localStorage. A value that cannot be
// read, or does not fit, counts as missing; without localStorage nothing is remembered.
import type { XY } from "./layout";

const PREFIX = "netavail.";

/// `check` gives nothing for a value that does not fit.
function item<T>(name: string, check: (saved: unknown) => T | undefined) {
  const key = PREFIX + name;
  return {
    get(): T | undefined {
      try {
        const text = localStorage.getItem(key);
        return text === null ? undefined : check(JSON.parse(text));
      } catch {
        return undefined;
      }
    },
    set(value?: T) {
      try {
        if (value === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // A private window or a full disk
      }
    },
  };
}

const flag = (saved: unknown) => (typeof saved === "boolean" ? saved : undefined);
const isXY = (p: unknown): p is XY => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

/// Place names on the map, not numbers
export const names = item("names", flag);
/// The list is a narrow rail
export const folded = item("folded", flag);
/// Where the user moved the nodes of a topology, around the centre of the map
export const moved = (topology: string, nodes: number) =>
  item(`moved.${topology}`, (saved) => (Array.isArray(saved) && saved.length === nodes && saved.every(isXY) ? (saved as XY[]) : undefined));
