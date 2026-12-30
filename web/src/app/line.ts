// The algorithm line. It starts at the sign with the pair, each station is an algorithm, and
// the sign at the end says what gets computed, with the p's under it.
import type { AlgorithmInfo } from "../pkg/netavail_wasm";
import { CARDS, info } from "./card";
import { button, icon, span } from "./dom";
import { setEnd, type Pair } from "./input";
import { closePanel, listKeys, opener, togglePanel } from "./panel";
import { ownCount, type Of } from "./probs";
import { complete, KINDS, plan, RESULTS, stops, type Choice, type Kind } from "./route";
import * as settings from "./settings";
import { field, TITLES, type ProbHost } from "./table";

/// Its height when it is open; matches #line in line.css
export const LINE = 104;
const ENDS = { from: "From", to: "To" } as const;
type End = keyof typeof ENDS;
const PRESETS: Record<Of, number[]> = { node: [0.9, 0.99, 0.999, 0.9999], link: [0.99, 0.999, 0.9999, 1] };

type Option = { id: string; name: string; hint?: string; before?: Kind; after?: Kind };

export type LineHost = ProbHost & {
  /// The nodes of the current topology, and the chosen pair
  labels(): string[];
  pair(): Pair;
  setPair(pair: Pair): void;
  /// Opens the table of single p's.
  openTable(): void;
  /// Other algorithms were chosen; with `goal`, something else gets computed.
  chosen(goal: boolean): void;
};

/// `list`: what the engine has; it decides which stations there are to choose from.
export function createLine(root: HTMLElement, list: AlgorithmInfo[], host: LineHost) {
  // ---- The pair ----

  const pairSign = opener("sign", openPair);
  const pairCell = span("cell end-cell", pairSign);
  /// Set while its panel is open
  let markPair: (() => void) | undefined;

  function updatePair() {
    const names = host.labels();
    const { from, to } = host.pair();
    const text = from === undefined ? "All pairs" : `${names[from]} → ${to === undefined ? "?" : names[to]}`;
    pairSign.title = text;
    pairSign.setAttribute("aria-label", `Pair: ${text}`);
    pairSign.replaceChildren(
      ...(from === undefined ? [icon("all"), span("one", text)] : [span("one", names[from]), icon("to"), span("one", to === undefined ? "?" : names[to])]),
      icon("down"),
    );
    markPair?.();
  }

  function openPair() {
    const names = host.labels();
    const order = names.map((_, i) => i).sort((a, b) => names[a].localeCompare(names[b], "de", { numeric: true }));
    const count = (names.length * (names.length - 1)) / 2;
    const all = button("All pairs", () => host.setPair({}), icon("all"), span("name", "All pairs"), span("count", String(count)));
    const rows: Record<End, HTMLButtonElement[]> = { from: [], to: [] };
    const column = (end: End) => {
      const row = (n: number) => (rows[end][n] = button(names[n], () => host.setPair(setEnd(host.pair(), end, n)), span("name", names[n])));
      const el = span("list", ...order.map(row));
      el.setAttribute("role", "group");
      el.setAttribute("aria-label", ENDS[end]);
      listKeys(el);
      return span("column", span("head", ENDS[end]), el);
    };
    const body = span("pairs", all, span("columns", column("from"), column("to")));
    const mark = () => {
      const pair = host.pair();
      all.setAttribute("aria-pressed", String(pair.from === undefined));
      for (const end of ["from", "to"] as const) {
        rows[end].forEach((row, n) => {
          const on = pair[end] === n;
          if (on && row.getAttribute("aria-pressed") !== "true") row.scrollIntoView({ block: "nearest" });
          row.setAttribute("aria-pressed", String(on));
          row.disabled = end === "to" && (pair.from === undefined || pair.from === n);
        });
      }
    };
    const { from } = host.pair();
    togglePanel({
      by: pairSign,
      cell: pairCell,
      body,
      first: from === undefined ? all : rows.from[from],
      also: (el) => el.closest(".node") !== null, // The pair can be chosen on the map too
      closed: () => (markPair = undefined),
    });
    if (!body.isConnected) return; // It was open
    markPair = mark;
    mark();
  }

  // ---- The p's: a panel for all nodes and all links; single ones are in the table ----

  const pButton = opener("p", openP);
  let refreshPanel: (() => void) | undefined;

  function updateP() {
    const [probs, own] = [host.probs(), host.own()];
    const parts = (["node", "link"] as const).map((of) => {
      const n = ownCount(own, of);
      return {
        text: `${n ? "" : "All "}${TITLES[of]}: p ${probs[of]}${n ? `, ${n} with their own` : ""}`,
        show: [icon(of), String(probs[of]), ...(n ? [span("own-count", `+${n}`)] : [])],
      };
    });
    pButton.title = parts.map((p) => p.text).join("\n");
    pButton.setAttribute("aria-label", parts.map((p) => p.text).join("; "));
    pButton.replaceChildren(...parts.map((p) => span("one-p", ...p.show)), icon("down"));
    refreshPanel?.();
  }

  function openP() {
    const row = (of: Of) => {
      const name = `All ${host.names(of).length} ${TITLES[of]}`;
      const box = field(`p of ${name}`, () => host.probs()[of], (p) => p !== undefined && host.setAll(of, p));
      const chips = PRESETS[of].map((p) => button(`${name}: p ${p}`, () => host.setAll(of, p), document.createTextNode(String(p))));
      const own = span("own-note");
      const el = span("prob", span("what", icon(of), name, own), box.input, ...chips);
      // The map shows what this p is for
      el.onpointerenter = () => host.light({ of });
      el.addEventListener("focusin", () => host.light({ of }));
      box.input.onkeydown = (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault(); // Or it presses the button the focus moves to
        closePanel();
        pButton.focus();
      };
      const refresh = () => {
        if (document.activeElement !== box.input) box.refresh();
        chips.forEach((c, i) => c.setAttribute("aria-pressed", String(PRESETS[of][i] === host.probs()[of])));
        const n = ownCount(host.own(), of);
        own.textContent = n ? `except ${n}` : "";
      };
      refresh();
      return { box, el, refresh };
    };
    const both = [row("node"), row("link")];
    const more = button("Set single nodes and links", () => {
      closePanel();
      host.openTable();
    }, icon("table"), span("name", "Set single nodes and links"));
    more.onpointerenter = () => host.light();
    more.addEventListener("focusin", () => host.light());
    const body = span("probs", ...both.map((r) => r.el), more);
    const { input } = both[0].box;
    togglePanel({
      by: pButton,
      cell: goal.cell,
      body,
      first: input,
      closed() {
        both.forEach((r) => r.box.commit());
        refreshPanel = undefined;
        host.light();
      },
    });
    if (!body.isConnected) return; // It was open
    refreshPanel = () => both.forEach((r) => r.refresh());
    input.select();
  }

  // ---- The algorithms; every stop stays in the page, so the line can grow and shrink ----

  let choice = complete(list, settings.choice.get() ?? {});
  const parts = [...KINDS, "goal" as const].map((part) => {
    const el = opener(part === "goal" ? "sign" : "stop", () => openOptions(part));
    // Beside the label: what it does
    const about = span("about");
    return { part, el, about, cell: span(part === "goal" ? "cell end-cell goal" : "cell", el, about) };
  });
  const goal = parts[3];
  goal.cell.append(pButton);

  function options(part: Kind | "goal"): Option[] {
    if (part === "goal") return KINDS.map((k) => ({ id: k, name: RESULTS[k], before: k }));
    return list
      .filter((a) => a.kind === part)
      .map((a) => ({ id: a.id, name: a.name, hint: a.summary, after: a.input as Kind | undefined }));
  }

  function updateStops() {
    const on = stops(list, choice);
    for (const { part, el, cell, about } of parts) {
      const all = options(part);
      const now = all.find((o) => o.id === choice[part])!;
      const more = all.length > 1 ? [icon("down")] : [];
      el.disabled = all.length < 2;
      el.title = now.hint ?? "";
      if (part === "goal") {
        el.setAttribute("aria-label", `Compute: ${now.name}`);
        el.replaceChildren(icon(choice.goal), span("one", now.name), ...more);
        continue;
      }
      el.setAttribute("aria-label", `${RESULTS[part]}: ${now.name}`);
      el.replaceChildren(span("ring", icon(part)), span("label", now.name, ...more));
      // With several to choose from, the menu has their icons
      about.replaceChildren(...(all.length === 1 && CARDS[now.id] ? [span("same", now.name), info(now.id)] : []));
      cell.classList.toggle("off", !on.includes(part));
      cell.inert = !on.includes(part);
    }
    // Only availability takes a p
    pButton.classList.toggle("none", choice.goal !== "availability");
  }

  function openOptions(part: Kind | "goal") {
    const { el, cell } = parts.find((p) => p.part === part)!;
    const all = options(part);
    const items = all.map((o) => {
      const item = button(o.name, () => {
        closePanel();
        choose({ ...choice, [part]: o.id });
        el.focus({ preventScroll: true });
      });
      item.title = o.hint ?? "";
      item.setAttribute("aria-pressed", String(o.id === choice[part]));
      if (o.after) item.setAttribute("aria-label", `${o.name}, from ${RESULTS[o.after].toLowerCase()}`);
      item.append(...(o.before ? [icon(o.before)] : []), span("name", o.name), ...(o.after ? [icon(o.after)] : []));
      return item;
    });
    const body = span("options", ...items.map((item, i) => span("option", item, ...(CARDS[all[i].id] ? [info(all[i].id)] : []))));
    listKeys(body);
    togglePanel({ by: el, cell, body, first: items.find((i) => i.getAttribute("aria-pressed") === "true") ?? items[0] });
  }

  function set(next: Choice) {
    choice = next;
    settings.choice.set(choice);
    updateStops();
  }

  function choose(next: Choice) {
    const before = choice.goal;
    set(next);
    host.chosen(choice.goal !== before);
  }

  // The line goes from one sign to the other, however wide they get
  const track = span("track", pairCell, ...parts.map((p) => p.cell));
  const ends = new ResizeObserver(() => {
    track.style.setProperty("--left", `${pairCell.offsetWidth}px`);
    track.style.setProperty("--right", `${goal.cell.offsetWidth}px`);
  });
  ends.observe(pairCell);
  ends.observe(goal.cell);

  updateStops();
  root.replaceChildren(track);

  return {
    track,
    /// What the choices make of a run.
    chosen: () => ({
      choice,
      plan: plan(list, choice),
      steps: stops(list, choice).map((kind) => ({ kind, name: list.find((a) => a.id === choice[kind])!.name })),
    }),
    /// Brings back the algorithms of an earlier run.
    set: (next: Choice) => set(complete(list, next)),
    updatePair,
    updateP,
    /// The panel for choosing the pair is open.
    choosingPair: () => markPair !== undefined,
    usesP: () => choice.goal === "availability",
  };
}
