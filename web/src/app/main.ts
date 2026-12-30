// The page: which topology is on show, and what the panels, the keys and the address do to it.
import "@fontsource-variable/overpass";
import "./styles/base.css";
import "./styles/list.css";
import "./styles/map.css";
import { button, icon } from "./dom";
import { createList } from "./list";
import { createMap } from "./map";
import * as settings from "./settings";
import { createSource } from "./source";
import { loadTopologies, type Topology } from "./topologies";

/// The first visit starts here
const FIRST = "Germany_17";

const $ = <T extends Element>(q: string) => document.querySelector<T>(q)!;
const tools = $<HTMLElement>("#tools");

function start(topologies: Topology[]) {
  let current = 0;
  let names = settings.names.get() ?? true;

  const list = createList($("#gallery"), $("#fold"), topologies, {
    open: go,
    resized: () => show(420),
  });
  const map = createMap($("#stage"), {
    room: () => ({ left: list.width() }),
    names: () => names,
    moved,
  });
  const source = createSource($("#source"));

  function show(ms: number) {
    map.show(topologies[current], ms);
    drawTools();
  }

  function go(i: number, ms = 520) {
    current = (i + topologies.length) % topologies.length;
    const { name } = topologies[current];
    list.mark(current);
    source.set(name);
    history.replaceState(null, "", `#${encodeURIComponent(name)}`);
    show(ms);
  }

  function moved() {
    list.redraw(current);
    drawTools();
  }

  function toggleNames() {
    if (!topologies[current].places) return;
    names = !names;
    settings.names.set(names);
    map.relabel();
    drawTools();
  }

  function drawTools() {
    const reset = button("Undo moved nodes", () => {
      map.reset();
      moved();
    }, icon("undo"));
    // It says what a press brings, not what is on
    const numbers = button(names ? "Numbers (N)" : "Names (N)", toggleNames, document.createTextNode(names ? "01" : "Abc"));
    numbers.className = "numbers";
    tools.replaceChildren(
      ...(map.isMoved() ? [reset] : []),
      ...(topologies[current].places ? [numbers] : []),
      button("Zoom in", () => map.zoom(1.5), icon("plus")),
      button("Zoom out", () => map.zoom(1 / 1.5), icon("minus")),
      button("Fit", map.fit, icon("fit")),
    );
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
  };
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    keys[e.key]();
  });

  const inAddress = () => topologies.findIndex((t) => t.name === decodeURIComponent(location.hash.slice(1)));
  addEventListener("hashchange", () => inAddress() >= 0 && go(inAddress()));
  addEventListener("resize", () => show(0));
  const first = inAddress() >= 0 ? inAddress() : topologies.findIndex((t) => t.name === FIRST);
  go(Math.max(first, 0), 0);
}

$("#docs").append(icon("docs"));
$("#github").append(icon("github"));
try {
  const topologies = await loadTopologies();
  // The names are measured, so their font has to be there first
  await document.fonts.load('650 14px "Overpass Variable"').catch(() => {});
  start(topologies);
} catch (e) {
  console.error(e);
  $("#gallery").textContent = "The topologies could not be loaded. Reload the page to try again.";
}
