// The word before a run that takes long.
import { button, icon, span } from "./dom";
import type { Asked } from "./runs";
import * as settings from "./settings";

/// Of those that finish within seconds when links fail too: from path sets, and from cut sets.
const QUICK_LINKS = ["Abilene", "HiberniaUk", "polska", "Germany_17", "Spain", "Sweden"];
const QUICK_LINK_CUTS = ["Abilene", "HiberniaUk"];

/// By measured times of the algorithms a new visitor starts with, not by size: brain has the
/// most nodes and takes seconds. Path sets alone are always quick.
export function isLong({ topology, plan, links, total }: Pick<Asked, "topology" | "plan" | "links" | "total">): boolean {
  if (!plan.cuts && !plan.availability) return false;
  if (links) return !(plan.cuts ? QUICK_LINK_CUTS : QUICK_LINKS).includes(topology);
  if (topology === "Germany_50") return total > 1 || plan.cuts !== undefined;
  return total > 1 && (topology === "pioro40" || (topology === "ta2" && plan.cuts !== undefined));
}

export function warning(threads: number, run: () => void) {
  const line = (kind: Parameters<typeof icon>[0], text: string) => span("why", icon(kind), span("", text));
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = settings.warned.get() ?? false;
  box.onchange = () => settings.warned.set(box.checked || undefined);
  const again = document.createElement("label");
  again.append(box, "Don’t show this again");
  const go = button("Run", run, icon("run"), span("t", "Run"));
  go.className = "go-on";
  const body = span(
    "warn",
    span("head-line", icon("long"), span("", "This can take minutes")),
    line("branch", "It runs in the background"),
    line("chip", threads > 1 ? `It uses up to ${threads} processor threads` : "It uses one processor thread"),
    line("page", "Closing the page stops it"),
    again,
    go,
  );
  return { body, go };
}
