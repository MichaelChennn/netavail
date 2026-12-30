// The page: which topology is on show, what was chosen for it, and which panels are open.
import "@fontsource-variable/overpass";
import "./styles/base.css";
import "./styles/list.css";
import "./styles/map.css";
import "./styles/line.css";
import "./styles/table.css";
import "./styles/card.css";
import "./styles/runs.css";
import "./styles/failed.css";
import "./styles/result.css";
import "./styles/pairs.css";
import type { AlgorithmInfo } from "../pkg/netavail_wasm";
import { Pool } from "../pool";
import { button, icon } from "./dom";
import { createEngine, spawn, threads } from "./engine";
import { clickNode, validPair, type Pair } from "./input";
import { createHistory, stored } from "./history";
import { isolate } from "./isolate";
import { job } from "./job";
import { createLine, LINE } from "./line";
import { createList } from "./list";
import { createMap } from "./map";
import { closePanel, panelOpen } from "./panel";
import { tick } from "./parts";
import { completeOwn, completeProbs, withOwn, type Of, type Own } from "./probs";
import { createResult } from "./result";
import { createRun } from "./run";
import { costOf, keyOf, type Run } from "./runs";
import * as settings from "./settings";
import { createSign } from "./sign";
import { createSource } from "./source";
import { createTable, TABLE, type ProbHost } from "./table";
import type { Order, Task } from "./tasks";
import { loadTopologies, numbers, type Topology } from "./topologies";

/// The first visit starts here
const FIRST = "Germany_17";
/// Runs shorter than this do not show that they are running
const QUIET_MS = 150;

const $ = <T extends Element>(q: string) => document.querySelector<T>(q)!;
const page = document.documentElement;
const tools = $<HTMLElement>("#tools");
const hang = $<HTMLElement>("#hang");
const [play, shut, flap] = [$<HTMLButtonElement>("#play"), $<HTMLButtonElement>("#shut"), $<HTMLButtonElement>("#flap")];

function start(topologies: Topology[], algorithms: AlgorithmInfo[], pool: Pool) {
  let current = 0;
  let names = settings.names.get() ?? true;
  /// Both start folded: the maps come first
  let lineOpen = false;
  let tableOpen = false;

  const topology = () => topologies[current];
  const labels = (t = topology()) => (names && t.places) || numbers(t);

  // ---- What was chosen: the pair and single p's per topology, the p's for all in every one ----

  const pair = () => validPair(settings.pair(topology().name).get() ?? {}, topology().nodes);
  const own = (): Own => completeOwn(settings.own(topology().name).get() ?? {}, { node: topology().nodes, link: topology().edges });

  function setPair(next: Pair) {
    settings.pair(topology().name).set(next);
    line.updatePair();
    map.markEnds();
    changed();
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
    changed();
  }

  // ---- The runs of each topology, and the one on show ----

  const runs = createHistory(stored, () => list.draw());
  /// Neither: the topology itself
  let shown: Run | undefined;
  let watched: Task | undefined;
  /// Just started. What was on show stays for a moment, as most runs are quick.
  let quiet: Task | undefined;
  const onShow = () => shown ?? watched;
  /// A run on its way that is on show keeps what it was given
  const locked = () => watched !== undefined && watched.state !== "failed";

  function order(): Order | undefined {
    const { choice, plan, steps } = line.chosen();
    const probs = probHost.probs();
    const made = job(topology().raw, plan, pair(), probs, own());
    if (!made) return undefined;
    const links = made.args.linkProb !== undefined;
    return { job: made, asked: { topology: topology().name, pair: pair(), choice, plan, probs, own: own(), links, steps, total: made.pairs.length } };
  }

  /// The choices differ from those the shown run was made with, or are being run right now.
  function outdated() {
    const now = order();
    return watched !== undefined || !shown || !now || keyOf(now.asked) !== keyOf(shown);
  }

  /// Something that goes into a run has changed.
  function changed() {
    runButton.draw();
    if (!shown) return;
    const before = result.all();
    result.stale(outdated());
    if (result.all() !== before) map.markEnds();
  }

  /// The same run, finished or on its way
  function twin({ asked }: Order): Run | Task | undefined {
    const key = keyOf(asked);
    return runs.same(key) ?? engine.tasks.of(asked.topology).find((t) => t.state !== "failed" && keyOf(t) === key);
  }

  function begin(next: Order) {
    const there = twin(next);
    if (there) return open(there);
    const task = engine.tasks.add(next);
    quiet = watched = task;
    drawWatched();
    changed();
    list.draw();
    setTimeout(() => {
      if (quiet === task) quiet = undefined;
      if (!engine.tasks.has(task)) return;
      if (watched !== task || task.state === "failed") return listed();
      shown = undefined;
      result.set();
      list.mark(current, task.id);
      drawWatched();
      drawLine();
      show(420);
    }, QUIET_MS);
  }

  function listed() {
    list.draw();
    drawWatched();
  }

  /// A run is over. Whoever was watching it sees what it gave; otherwise it waits in the list.
  function over(task: Task, run?: Run) {
    const watching = watched === task;
    if (run) {
      if (!watching) run.unseen = true;
      runs.add(run);
    }
    if (!watching) listed();
    else if (run) open(run);
    else open(engine.tasks.has(task) ? task : undefined); // It failed, or was taken off the list
  }

  /// Shows a run with everything it was made with back on the line, or the topology itself.
  function open(what?: Run | Task) {
    closePanel();
    [shown, watched] = what && "job" in what ? [undefined, what] : [what, undefined];
    if (shown?.unseen) {
      delete shown.unseen;
      runs.save(shown);
    }
    if (what) {
      current = topologies.findIndex((t) => t.name === what.topology);
      settings.pair(what.topology).set(what.pair);
      settings.own(what.topology).set(what.own);
      settings.probs.set(what.probs);
      line.set(what.choice);
      withP();
    }
    arrive(420);
  }

  function remove(run: Run) {
    const wasShown = shown === run;
    runs.remove(run, wasShown);
    if (wasShown) open();
  }

  function takeBack(run: Run) {
    const wasShown = runs.takeBack(run);
    if (wasShown && !onShow() && run.topology === topology().name) open(run);
  }

  /// Everything about the run on its way that is on show
  function drawWatched() {
    if (locked()) closePanel();
    page.classList.toggle("running", locked());
    line.track.inert = locked();
    runButton.show(watched === quiet ? undefined : watched);
    drawTable();
    if (watched) sign.task(watched);
    else if (shown) sign.run(shown);
    else sign.clear();
  }

  // ---- The engine, and what shows its runs ----

  const engine = createEngine(pool, spawn, {
    json: (name) => JSON.stringify(topologies.find((t) => t.name === name)!.raw),
    listed,
    progress: () => ticked(),
    over,
    redone(run, there) {
      if (there && shown !== run) run.unseen = true;
      list.draw();
    },
  });

  function ticked() {
    tick(engine.tasks.running());
    runButton.tick();
  }
  setInterval(ticked, 250);

  const sign = createSign(hang, { labels: () => labels(), picked: () => result.picked(), openLine: toggleLine, leave: () => open() });
  const result = createResult($("#result"), {
    labels: () => labels(),
    links: () => topology().links,
    numbers: () => labels() !== topology().places,
    mark: (kind, set) => map.mark(kind, set),
    looked() {
      map.markEnds();
      if (shown) sign.run(shown);
    },
    sets: engine.sets,
    stopSets: engine.stopSets,
    redo: engine.redo,
    redoing: engine.redoing,
    cost: (run, report) => costOf(run, report, runs.of(run.topology)),
    resized: show,
  });

  // ---- The parts of the page ----

  const list = createList($("#gallery"), $("#fold"), topologies, {
    open: (i) => go(i),
    runs: (i) => {
      const { name } = topologies[i];
      // Of other topologies only what is on its way, or has not been looked at
      const done = runs.of(name).filter((r) => i === current || r.unseen || engine.redoing(r));
      return [...done, ...engine.tasks.of(name).filter((t) => t !== quiet)];
    },
    openRun: open,
    stop: engine.tasks.stop,
    redoing: (run) => engine.redoing(run),
    remove,
    leaving: runs.leaving,
    takeBack,
    labels: (i) => labels(topologies[i]),
    resized: () => show(420),
  });
  const line = createLine($("#route"), algorithms, {
    ...probHost,
    labels: () => labels(),
    pair,
    setPair,
    openTable() {
      openTable(true);
      table.edit();
    },
    chosen(goal) {
      if (goal) {
        const before = tableOpen;
        withP();
        if (before === tableOpen) map.relabel();
        else show(420);
      }
      changed();
    },
  });
  const runButton = createRun($("#route"), line.track, {
    order,
    start: begin,
    there(next) {
      const it = twin(next);
      return it && (it === shown ? "shown" : "listed");
    },
    stop: engine.tasks.stop,
    ids: () => topology().raw.nodes.map((n) => n.id),
    threads: pool.size,
  });
  const map = createMap($("#stage"), {
    room: () => ({ left: list.width(), right: tableOpen ? TABLE : 0, top: lineOpen ? LINE : 0, bottom: result.foot() }),
    names: () => names,
    ends: () => (result.all() ? result.inSight() : lineOpen || onShow() ? pair() : {}),
    own: () => (lineOpen && line.usesP() ? own() : { node: {}, link: {} }),
    pressed,
    moved,
  });
  const table = createTable($("#table"), probHost);
  const source = createSource($("#source"));

  function show(ms: number) {
    page.style.setProperty("--foot", `${result.foot()}px`);
    map.show(topology(), ms);
    drawTools();
  }

  function go(i: number, ms = 520) {
    closePanel();
    current = (i + topologies.length) % topologies.length;
    shown = watched = undefined;
    arrive(ms);
  }

  /// The topology or the run on show is another one.
  function arrive(ms: number) {
    const { name } = topology();
    list.mark(current, onShow()?.id);
    runs.recall(name).then(() => topology().name === name && runButton.draw());
    source.set(name);
    history.replaceState(null, "", `#${encodeURIComponent(name)}`);
    result.set(shown);
    drawWatched();
    drawLine();
    show(ms);
    line.updatePair();
    table.rebuild();
    updateP();
  }

  /// With the table open a click goes to the row, and with all pairs on show it looks one up. It
  /// chooses the pair to run while the panel for that is open, or when there is neither.
  function pressed(of: Of, i: number) {
    if (locked()) return;
    const choosing = of === "node" && line.choosingPair();
    if (tableOpen && !choosing) table.edit(of, i);
    else if (of === "node" && result.all() && !choosing) result.opened() || result.station(i);
    else if (of === "node" && lineOpen) setPair(clickNode(pair(), i));
  }

  function moved() {
    list.redraw(current);
    drawTools();
  }

  function toggleNames() {
    if (!topology().places) return;
    const before = result.foot();
    names = !names;
    settings.names.set(names);
    listed();
    result.render();
    if (result.foot() === before) map.relabel();
    else show(320); // The rows have another height
    line.updatePair();
    table.rebuild();
    drawTools();
  }

  function toggleLine() {
    closePanel();
    if (lineOpen) openTable(false);
    lineOpen = !lineOpen;
    // The sign cannot speak for choices that have not run: the run stays in the list
    if (!lineOpen && shown && !watched && outdated()) open();
    drawLine();
    if (lineOpen) shut.focus({ preventScroll: true });
    else if (onShow()) sign.focus();
    else play.focus({ preventScroll: true });
    show(420);
  }

  function drawLine() {
    const runs = onShow() !== undefined;
    page.classList.toggle("lined", lineOpen);
    page.classList.toggle("ran-on", runs);
    $<HTMLElement>("#line").inert = !lineOpen;
    play.inert = lineOpen || runs;
    hang.inert = lineOpen || !runs;
  }

  /// Only availability takes a p.
  function withP() {
    page.classList.toggle("with-p", line.usesP());
    if (!line.usesP() && tableOpen) {
      tableOpen = false;
      drawTable();
    }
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
    $<HTMLElement>("#table").inert = !tableOpen || locked();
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
    else if (result.opened()) result.goBack();
    else if (lineOpen) toggleLine();
    else if (onShow()) open();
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

  withP();
  const first = inAddress() >= 0 ? inAddress() : topologies.findIndex((t) => t.name === FIRST);
  go(Math.max(first, 0), 0);
}

$("#docs").append(icon("docs"));
$("#github").append(icon("github"));
shut.append(icon("up"));
if (!(await isolate())) {
  try {
    const pool = new Pool(spawn, threads());
    const [topologies, { algorithms }] = await Promise.all([
      loadTopologies(),
      pool.algorithms(),
      // The names are measured, so their font has to be there first
      document.fonts.load('650 14px "Overpass Variable"').catch(() => {}),
    ]);
    start(topologies, algorithms, pool);
  } catch (e) {
    console.error(e);
    $("#gallery").textContent = "The page could not be loaded. Reload it to try again.";
  }
}
