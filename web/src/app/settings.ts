// What the page remembers between visits, all of it in localStorage. A value that cannot be
// read, or does not fit, counts as missing. Without localStorage it lasts as long as the page.
import type { Pair } from "./input";
import type { XY } from "./layout";
import type { Own, Probs } from "./probs";
import type { Choice } from "./route";

const PREFIX = "netavail.";
/// What was read or set since the page was opened
const now = new Map<string, unknown>();

/// `check` gives nothing for a value that does not fit.
function item<T>(name: string, check: (saved: unknown) => T | undefined) {
  const key = PREFIX + name;
  const read = () => {
    try {
      const text = localStorage.getItem(key);
      return text === null ? undefined : check(JSON.parse(text));
    } catch {
      return undefined;
    }
  };
  return {
    get(): T | undefined {
      if (!now.has(key)) now.set(key, read());
      return now.get(key) as T | undefined;
    },
    set(value?: T) {
      now.set(key, value);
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
/// Whoever reads one of these fills in what is missing and drops what does not fit.
const partly = <T>(saved: unknown) => (typeof saved === "object" && saved !== null ? (saved as Partial<T>) : undefined);
const isXY = (p: unknown): p is XY => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

/// Place names on the map, not numbers
export const names = item("names", flag);
/// The list is a narrow rail
export const folded = item("folded", flag);
/// How the numbers of all pairs are shown
export type Look = "matrix" | "list";
export const look = item("look", (saved): Look | undefined => (saved === "matrix" || saved === "list" ? saved : undefined));
/// Long runs start without a word before them
export const warned = item("warned", flag);
/// Where the user moved the nodes of a topology, around the centre of the map
export const moved = (topology: string, nodes: number) =>
  item(`moved.${topology}`, (saved) => (Array.isArray(saved) && saved.length === nodes && saved.every(isXY) ? (saved as XY[]) : undefined));
/// What to compute, and with which algorithms
export const choice = item("choice", partly<Choice>);
/// The p for all nodes, and for all links
export const probs = item("p", partly<Probs>);
/// Nodes and links of a topology with a p of their own
export const own = (topology: string) => item(`own.${topology}`, partly<Own>);
/// The pair chosen last in a topology
export const pair = (topology: string) => item(`pair.${topology}`, partly<Pair>);
