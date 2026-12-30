// The table for giving single nodes and links a p of their own. A row left empty
// follows the p for all, which stands in the first row.
import { button, icon, span } from "./dom";
import { parseP } from "./input";
import { ownCount, type Of, type Own, type Probs } from "./probs";

/// What the line and the table share with the map.
export type ProbHost = {
  names(of: Of): string[];
  probs(): Probs;
  setAll(of: Of, p: number): void;
  own(): Own;
  /// No `i`: every node or link gives its own p back.
  setOwn(of: Of, i?: number, p?: number): void;
  /// Lights up on the map what a p is for; no `i` means all of them.
  light(what?: { of: Of; i?: number }): void;
};

/// A box for a p. Half a number is not a p yet: it is taken on leaving, or the last one stays.
/// With `all`, the box may be empty and shows that p instead.
export function field(label: string, get: () => number | undefined, set: (p?: number) => void, all?: () => number) {
  const input = document.createElement("input");
  Object.assign(input, { type: "text", inputMode: "decimal", autocomplete: "off", title: label });
  input.setAttribute("aria-label", label);
  const wrong = () => parseP(input.value) === null && !(all && input.value.trim() === "");
  const refresh = () => {
    input.value = String(get() ?? "");
    if (all) input.placeholder = String(all());
    input.removeAttribute("aria-invalid");
  };
  const commit = () => {
    const p = parseP(input.value) ?? undefined;
    if (!wrong() && p !== get()) set(p);
    refresh();
  };
  input.oninput = () => input.toggleAttribute("aria-invalid", wrong());
  input.onblur = commit;
  refresh();
  return { input, commit, refresh };
}

/// Its width when it is open; matches #table in table.css
export const TABLE = 320;

export const TITLES: Record<Of, string> = { node: "nodes", link: "links" };

export function createTable(root: HTMLElement, host: ProbHost) {
  let of: Of = "node";
  let rows: { el: HTMLElement; i?: number; box: ReturnType<typeof field> }[] = [];
  let marks = () => {};

  function row(name: string, i?: number) {
    const label = `p of ${name}`;
    const box =
      i === undefined
        ? field(label, () => host.probs()[of], (p) => p !== undefined && host.setAll(of, p))
        : field(label, () => host.own()[of][i], (p) => host.setOwn(of, i, p), () => host.probs()[of]);
    const undo = button(i === undefined ? `Use this p for all ${TITLES[of]}` : "Use the p for all", () => host.setOwn(of, i), icon("undo"));
    const el = span(i === undefined ? "row all" : "row", span("name", name), undo, box.input);
    el.title = name;
    el.onpointerenter = () => host.light({ of, i });
    box.input.onfocus = () => {
      box.input.select();
      host.light({ of, i });
    };
    return { el, i, box };
  }

  /// Another topology, tab or way of naming: new rows.
  function rebuild() {
    // The rows on their way out must not save into the new topology
    for (const r of rows) r.box.input.onblur = null;
    const names = host.names(of);
    const order = names.map((_, i) => i).sort((a, b) => names[a].localeCompare(names[b], "de", { numeric: true }));
    rows = [row(`All ${names.length} ${TITLES[of]}`), ...order.map((i) => row(names[i], i))];
    const tabs = (["node", "link"] as const).map((o) => {
      const el = button(o === "node" ? "Nodes" : "Links", () => {
        of = o;
        rebuild();
      });
      el.setAttribute("aria-pressed", String(o === of));
      return { o, el };
    });
    marks = () => {
      for (const { o, el } of tabs) {
        const n = ownCount(host.own(), o);
        el.replaceChildren(icon(o), o === "node" ? "Nodes" : "Links", ...(n ? [span("own-count", String(n))] : []));
      }
    };
    const list = span("rows", ...rows.slice(1).map((r) => r.el));
    list.onpointerleave = () => host.light();
    rows[0].el.onpointerleave = () => host.light();
    root.replaceChildren(span("tabs", ...tabs.map((t) => t.el)), rows[0].el, list);
    refresh();
  }

  function refresh() {
    const own = host.own()[of];
    for (const { el, i, box } of rows) {
      if (document.activeElement !== box.input) box.refresh();
      el.classList.toggle("own", i === undefined ? Object.keys(own).length > 0 : i in own);
    }
    marks();
  }

  // Up, down and Enter walk the column; other keys typed here are not the gallery's shortcuts
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return;
    e.stopPropagation();
    const at = rows.findIndex((r) => r.box.input === document.activeElement);
    const step = { ArrowDown: 1, Enter: 1, ArrowUp: -1 }[e.key];
    if (at < 0 || !step) return;
    e.preventDefault();
    const next = rows[at + step];
    if (next) next.box.input.focus();
    else rows[at].box.commit();
  });
  root.addEventListener("focusout", (e) => !root.contains(e.relatedTarget as Node) && host.light());

  return {
    rebuild,
    refresh,
    /// Goes to the row of a node or link, or to the one for all of them.
    edit(what: Of = of, i?: number) {
      if (what !== of) {
        of = what;
        rebuild();
      }
      const r = rows.find((r) => r.i === i)!;
      r.box.input.focus();
      r.el.scrollIntoView({ block: "nearest" });
    },
  };
}
