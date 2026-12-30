// The page: which topology is on show, what was chosen for it, and which panels are open.
import "@fontsource-variable/overpass";
import "./styles/base.css";
import "./styles/list.css";
import "./styles/map.css";
import "./styles/line.css";
import "./styles/table.css";
import "./styles/card.css";
import type { AlgorithmInfo } from "../pkg/netavail_wasm";
import { button, icon } from "./dom";
import { createEngine } from "./engine";
import { clickNode, validPair, type Pair } from "./input";
import { createLine } from "./line";
import { createList } from "./list";
import { createMap } from "./map";
import { closePanel, panelOpen } from "./panel";
import { completeOwn, completeProbs, withOwn, type Of, type Own } from "./probs";
import * as settings from "./settings";
import { createSource } from "./source";
import { createTable, type ProbHost } from "./table";
import { loadTopologies, numbers, type Topology } from "./topologies";

/// The first visit starts here
const FIRST = "Germany_17";
/// Match #line in line.css and #table in table.css
const LINE = 104;
const TABLE = 320;

const $ = <T extends Element>(q: string) => document.querySelector<T>(q)!;
const page = document.documentElement;
const tools = $<HTMLElement>("#tools");
const [play, shut, flap] = [$<HTMLButtonElement>("#play"), $<HTMLButtonElement>("#shut"), $<HTMLButtonElement>("#flap")];

function start(topologies: Topology[], algorithms: AlgorithmInfo[]) {
  let current = 0;
  let names = settings.names.get() ?? true;
  /// Both start folded: the maps come first
  let lineOpen = false;
  let tableOpen = false;

  const topology = () => topologies[current];
  const labels = () => (names && topology().places) || numbers(topology());

  // ---- What was chosen: the pair and single p's per topology, the p's for all in every one ----

  const pair = () => validPair(settings.pair(topology().name).get() ?? {}, topology().nodes);
  const own = (): Own => completeOwn(settings.own(topology().name).get() ?? {}, { node: topology().nodes, link: topology().edges });

  function setPair(next: Pair) {
    settings.pair(topology().name).set(next);
    line.updatePair();
    map.markEnds();
  }

  const probHost: ProbHost = {
    names: (of) => (of === "node" ? labels() : topology().links.map(([a, b]) => `${labels()[a]} – ${labels()[b]}`)),
    probs: () => completeProbs(settings.probs.get() ?? {}),
    setAll(of, p) {
      settings.probs.set({ ...probHost.probs(), [of]: p });
      updateP();
    },
    own,
    setOwn(of, i, p) {
      settings.own(topology().name).set(i === undefined ? { ...own(), [of]: {} } : withOwn(own(), of, i, p));
      map.relabel();
      updateP();
    },
    light: (what) => map.light(what),
  };

  function updateP() {
    line.updateP();
    table.refresh();
  }

  // ---- The parts of the page ----

  const list = createList($("#gallery"), $("#fold"), topologies, {
    open: go,
    resized: () => show(420),
  });
  const line = createLine($("#route"), algorithms, {
    ...probHost,
    labels,
    pair,
    setPair,
    openTable() {
      openTable(true);
      table.edit();
    },
    goal() {
      page.classList.toggle("with-p", line.usesP());
      if (!line.usesP()) openTable(false);
      map.relabel();
    },
  });
  const map = createMap($("#stage"), {
    room: () => ({ left: list.width(), right: tableOpen ? TABLE : 0, top: lineOpen ? LINE : 0 }),
    names: () => names,
    ends: () => (lineOpen ? pair() : {}),
    own: () => (lineOpen && line.usesP() ? own() : { node: {}, link: {} }),
    pressed,
    moved,
  });
  const table = createTable($("#table"), probHost);
  const source = createSource($("#source"));

  function show(ms: number) {
    map.show(topology(), ms);
    drawTools();
  }

  function go(i: number, ms = 520) {
    closePanel();
    current = (i + topologies.length) % topologies.length;
    const { name } = topology();
    list.mark(current);
    source.set(name);
    history.replaceState(null, "", `#${encodeURIComponent(name)}`);
    show(ms);
    line.updatePair();
    line.updateP();
    table.rebuild();
  }

  /// With the table open a click goes to the row. It chooses the pair while its panel is open,
  /// or as long as there is no table.
  function pressed(of: Of, i: number) {
    if (tableOpen && !(of === "node" && line.choosingPair())) table.edit(of, i);
    else if (of === "node" && lineOpen) setPair(clickNode(pair(), i));
  }

  function moved() {
    list.redraw(current);
    drawTools();
  }

  function toggleNames() {
    if (!topology().places) return;
    names = !names;
    settings.names.set(names);
    map.relabel();
    line.updatePair();
    table.rebuild();
    drawTools();
  }

  function toggleLine() {
    closePanel();
    if (lineOpen) openTable(false);
    lineOpen = !lineOpen;
    drawLine();
    (lineOpen ? shut : play).focus({ preventScroll: true });
    show(420);
  }

  function drawLine() {
    page.classList.toggle("lined", lineOpen);
    $<HTMLElement>("#line").inert = !lineOpen;
    play.inert = lineOpen;
  }

  function openTable(open: boolean) {
    if (tableOpen === open) return;
    tableOpen = open;
    drawTable();
    map.light();
    show(420);
  }

  function drawTable() {
    page.classList.toggle("tabled", tableOpen);
    $<HTMLElement>("#table").inert = !tableOpen;
    flap.title = tableOpen ? "Fold the table" : "Set single nodes and links";
    flap.setAttribute("aria-label", flap.title);
    flap.setAttribute("aria-expanded", String(tableOpen));
    flap.replaceChildren(icon(tableOpen ? "right" : "table"));
  }

  function drawTools() {
    const reset = button("Undo moved nodes", () => {
      map.reset();
      moved();
    }, icon("undo"));
    // It says what a press brings, not what is on
    const toggle = button(names ? "Numbers (N)" : "Names (N)", toggleNames, document.createTextNode(names ? "01" : "Abc"));
    toggle.className = "numbers";
    tools.replaceChildren(
      ...(map.isMoved() ? [reset] : []),
      ...(topology().places ? [toggle] : []),
      button("Zoom in", () => map.zoom(1.5), icon("plus")),
      button("Zoom out", () => map.zoom(1 / 1.5), icon("minus")),
      button("Fit", map.fit, icon("fit")),
    );
  }

  // ---- Keys, the address, and the start ----

  play.onclick = shut.onclick = toggleLine;
  flap.onclick = () => {
    openTable(!tableOpen);
    if (tableOpen) table.edit();
  };

  /// One step back
  function escape() {
    if (tableOpen) openTable(false);
    else if (lineOpen) toggleLine();
  }

  const keys: Record<string, () => void> = {
    ArrowDown: () => go(current + 1),
    ArrowRight: () => go(current + 1),
    ArrowUp: () => go(current - 1),
    ArrowLeft: () => go(current - 1),
    "+": () => map.zoom(1.5),
    "=": () => map.zoom(1.5),
    "-": () => map.zoom(1 / 1.5),
    "0": map.fit,
    "[": list.toggle,
    n: toggleNames,
    r: toggleLine,
    Escape: escape,
  };
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !Object.hasOwn(keys, e.key)) return;
    if (e.key === "Escape" && panelOpen()) return; // It closes the panel first
    e.preventDefault();
    keys[e.key]();
  });

  const inAddress = () => topologies.findIndex((t) => t.name === decodeURIComponent(location.hash.slice(1)));
  addEventListener("hashchange", () => inAddress() >= 0 && go(inAddress()));
  addEventListener("resize", () => show(0));

  page.classList.toggle("with-p", line.usesP());
  drawLine();
  drawTable();
  const first = inAddress() >= 0 ? inAddress() : topologies.findIndex((t) => t.name === FIRST);
  go(Math.max(first, 0), 0);
}

$("#docs").append(icon("docs"));
$("#github").append(icon("github"));
shut.append(icon("up"));
try {
  const [topologies, algorithms] = await Promise.all([
    loadTopologies(),
    createEngine().algorithms(),
    // The names are measured, so their font has to be there first
    document.fonts.load('650 14px "Overpass Variable"').catch(() => {}),
  ]);
  start(topologies, algorithms);
} catch (e) {
  console.error(e);
  $("#gallery").textContent = "The page could not be loaded. Reload it to try again.";
}
