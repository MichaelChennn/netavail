// Maps beside the examples. A block with data-map shows what its output says: the lines of the
// output become buttons, and the map shows the one picked. Without this script the text stays as it is.
//   data-map="avail"  p and availability per line, for the pair of the command
//   data-map="cuts"   one cut set per line; "paths" the same with path sets
//   data-map="formats" results in three formats; data-format is the one of the block
//   data-map="file"   the topology written in the block; data-pair and data-result fill the sign
(async () => {
  const blocks = [...document.querySelectorAll(".code[data-map]")];
  if (!blocks.length) return;
  const root = new URL("../topologies/", document.currentScript.src);
  let germany;
  try { germany = await (await fetch(new URL("Germany_17.json", root))).json(); } catch { return; }

  const NS = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs, ...kids) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  };
  const div = (name, ...kids) => {
    const el = document.createElement("div");
    el.className = name;
    el.append(...kids);
    return el;
  };
  const span = (name, text) => Object.assign(document.createElement("span"), { className: name, textContent: text });

  /// Pushes apart stations closer than `gap`, like the map of the web page
  function spread(at, gap) {
    for (let round = 0, moved = true; moved && round < 300; round++) {
      moved = false;
      for (const a of at)
        for (const b of at) {
          const [dx, dy] = [a[0] - b[0], a[1] - b[1]];
          const d = Math.hypot(dx, dy);
          if (a === b || d >= gap - 0.1) continue;
          const push = (gap - d) / 2 / (d || 1);
          a[0] += dx * push; a[1] += dy * push;
          b[0] -= dx * push; b[1] -= dy * push;
          moved = true;
        }
    }
    return at;
  }

  // A network without positions stands on a straight line, its names under the stations
  function place(topology) {
    const { nodes } = topology;
    if (nodes[0].x === undefined) return { at: nodes.map((_, i) => [70 + i * 170, 45]), box: [-60, 0, 260 + (nodes.length - 1) * 170, 110], names: true };
    const [xs, ys] = [nodes.map((n) => n.x), nodes.map((n) => n.y)];
    const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
    const k = 640 / (Math.max(...ys) - y0);
    const at = spread(nodes.map((n) => [(n.x - x0) * k, (n.y - y0) * k]), 46);
    const [px, py] = [at.map((p) => p[0]), at.map((p) => p[1])];
    const [left, top] = [Math.min(...px), Math.min(...py)];
    return { at, box: [left - 30, top - 30, Math.max(...px) - left + 60, Math.max(...py) - top + 60], names: false };
  }

  const words = (x, y, size, content, name = "") => svg("text", { x, y, "font-size": size, class: name }, content);
  /// A yellow track with a black outline
  const track = (d) => [svg("path", { class: "track-edge", d }), svg("path", { class: "track", d })];

  /// The first lines of a sample, cut to what fits on a sheet
  function samples() {
    const text = (selector) => document.querySelector(selector).textContent.trim().split("\n");
    const short = (n) => `${String(n).slice(0, 6)}…`;
    const { topology, pairs: [pair] } = JSON.parse(text('.code[data-format="json"]')[1]);
    return {
      text: text('.code[data-map="avail"]').slice(1, 4),
      csv: text(".code[data-out-of]").slice(0, 3).map((line) => `${line.split(",").slice(0, 3).join(",")},…`),
      json: ["{", `  "topology": "${topology}", …`, '  "pairs": [{', `    "src": "${pair.src}", "dst": "${pair.dst}",`, `    "availability": [${pair.availability.map(short).join(", ")}]`, "  }]", "}"],
    };
  }

  /// Results on a track with a stop per format, and what each looks like
  function drawFormats(state) {
    const HEAD = 36;
    const LINE = 21;
    let y = 84;
    const stops = Object.entries(state.samples).map(([name, lines]) => {
      const stop = { name, lines, y, h: HEAD + lines.length * LINE + 20 };
      y += stop.h + 22;
      return stop;
    });
    const last = stops.at(-1).y + HEAD / 2;
    return svg("svg", { class: "net", viewBox: `0 0 520 ${y - 18}`, role: "img", "aria-label": "Results as text, CSV and JSON" },
      ...track(`M36 40V${last}H100${stops.slice(0, -1).map((s) => `M36 ${s.y + HEAD / 2}H100`).join("")}`),
      svg("path", { class: "plate", d: "M2 6H142V48H2z" }), words(72, 34, 18, "results", "on-plate"),
      ...stops.map((s) => svg("g", { class: s.name === state.format ? "sheet picked" : "sheet" },
        svg("path", { class: "paper", d: `M98 ${s.y}H518V${s.y + s.h}H98z` }),
        svg("path", { class: "plate", d: `M98 ${s.y}H518V${s.y + HEAD}H98z` }),
        svg("circle", { class: "dot", cx: 36, cy: s.y + HEAD / 2, r: 14 }),
        svg("text", { class: "on-plate left", x: 114, y: s.y + 25, "font-size": 18 }, s.name),
        ...s.lines.map((line, i) => svg("text", { class: "sample", x: 114, y: s.y + HEAD + 25 + i * LINE, "font-size": 15 }, line)))));
  }

  function draw(state) {
    if (state.kind === "formats") return drawFormats(state);
    const { topology, pair = [], kind, set = [] } = state;
    const { at, box, names } = place(topology);
    const ids = topology.nodes.map((n) => n.id);
    const has = (id) => set.includes(id);
    const step = (a, b) => set.some((id, i) => i && ((id === a && set[i - 1] === b) || (id === b && set[i - 1] === a)));
    const edges = topology.edges.map(({ source: a, target: b }) => {
      const [[x1, y1], [x2, y2]] = [at[ids.indexOf(a)], at[ids.indexOf(b)]];
      const name = kind === "paths" ? (step(a, b) ? "in" : "off") : kind === "cuts" && (has(a) || has(b)) ? "dead" : "";
      return svg("g", { class: name }, svg("line", { class: "casing", x1, y1, x2, y2 }), svg("line", { class: "rail-line", x1, y1, x2, y2 }));
    });
    const nodes = topology.nodes.map((n, i) => {
      const name = ["node"];
      if (pair.includes(n.id)) name.push("end");
      if (kind === "paths") name.push(has(n.id) ? "in" : "off");
      if (kind === "cuts" && has(n.id)) name.push("no");
      const [x, y] = at[i];
      const g = svg("g", { class: name.join(" ") }, svg("circle", { class: "dot", cx: x, cy: y, r: name.includes("end") ? 21 : 17 }), svg("text", { x, y: y + 6.5, "font-size": 16 }, n.id));
      if (names) g.append(svg("text", { class: "place", x, y: y + 48, "font-size": 18 }, n.label));
      return g;
    });
    return svg("svg", { class: "net", viewBox: box.join(" "), role: "img", "aria-label": `${topology.name}: ${state.sign.join(", ")}` }, ...edges, ...nodes);
  }

  // What stands under each figure; the first one is in the page, for readers without this script
  const panel = document.querySelector(".show");
  const first = panel?.querySelector(".caption p").innerHTML;
  const cite = panel?.querySelector(".cite").innerHTML;
  let cards = 0;
  const CAPTIONS = {
    avail: first,
    cuts: "<b>Figure 2.</b> One minimal cut set of Germany_17 [1], in red. When its nodes are down, their links are gone too, and 0 and 16 are cut apart. Pick another line of the output to see it.",
    formats: "<b>Figure 3.</b> What text, CSV and JSON look like, each cut short. The format of the example is yellow.",
    file: "<b>Figure 4.</b> The network in <code>tiny.json</code>. The two ends are yellow.",
  };
  /// "Figure 1", with a card that says the rest
  function caption(kind) {
    const [, name, text] = CAPTIONS[kind].match(/^<b>(.*?)\.<\/b> (.*)$/s);
    const p = document.createElement("p");
    p.innerHTML = text;
    const card = div("card", p);
    if (text.includes("[1]")) {
      const source = document.createElement("p");
      source.className = "cite";
      source.innerHTML = cite;
      card.append(source);
    }
    const label = Object.assign(document.createElement("button"), { type: "button", className: "fig-name", textContent: name });
    card.id = `about-figure-${++cards}`;
    label.setAttribute("aria-describedby", card.id);
    return div("caption", label, card);
  }

  const paint = (el, state) => el.replaceChildren(
    div("hang", span("pair", state.sign[0]), span("res", state.sign[1])),
    div("figure", div(`view ${state.kind}`, draw(state)), ...(panel ? [caption(state.kind)] : [])),
  );

  /// What a line of the output shows, or nothing
  function read(block, line) {
    const kind = block.dataset.map;
    const [from, to] = (block.querySelector(".c")?.textContent.match(/Germany_17 (\d+) (\d+)/) || []).slice(1);
    const pair = [from, to];
    const base = { topology: germany, pair, kind };
    if (kind === "avail") {
      const m = line.match(/^([\d.]+)\s+([\d.]+)$/);
      return m && { ...base, sign: [`${from} → ${to}   p ${m[1]}`, m[2]] };
    }
    const m = line.match(/^\[(.+)\]$/);
    return m && { ...base, set: m[1].split(", "), sign: [`${from} → ${to}`, kind === "cuts" ? `cut ${m[1]}` : `via ${m[1].split(", ").slice(1, -1).join(", ")}`] };
  }

  const states = new Map(); // block -> what it shows now
  const inline = new Map(); // block -> the map in the text
  let current; // the block on the panel
  const refresh = (block, state = states.get(block)) => {
    paint(inline.get(block), state);
    if (panel && block === current) paint(panel, state);
  };

  // Under the pointer, a line shows on the panel for as long as it is there
  let over;
  function preview(block, state) {
    if (over) paint(inline.get(over), states.get(over));
    over = block;
    if (block) paint(inline.get(block), state);
    if (panel) paint(panel, block ? state : states.get(current));
  }

  for (const block of blocks) {
    const kind = block.dataset.map;
    // Both blocks of the formats share one figure
    const shared = blocks.find((b) => b !== block && inline.has(b) && kind === "formats" && b.dataset.map === kind);
    const figure = shared ? inline.get(shared) : div(kind === "file" ? "shown-at short" : "shown-at");
    inline.set(block, figure);
    if (kind === "formats") {
      const { format } = block.dataset;
      states.set(block, { kind, format, samples: samples(), sign: ["Export", format] });
      block.addEventListener("pointerenter", (e) => {
        if (e.pointerType !== "mouse" || current === block) return;
        current = block;
        refresh(block);
      });
    } else if (kind === "file") {
      states.set(block, { topology: JSON.parse(block.textContent), pair: block.dataset.ends.split(","), kind, sign: [block.dataset.pair, block.dataset.result] });
    } else {
      const pre = block.querySelector("pre");
      const command = pre.querySelector(".c");
      const rows = [];
      const lines = command.nextSibling.textContent.split("\n").map((line) => {
        const state = read(block, line);
        if (!state) return line;
        const row = span("row", line);
        row.role = "button";
        row.tabIndex = 0;
        rows.push(row);
        const pick = () => {
          states.set(block, state);
          current = block; // also when another section is being read
          for (const r of rows) r.setAttribute("aria-pressed", String(r === row));
          refresh(block);
        };
        row.addEventListener("click", pick);
        row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
        row.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") preview(block, state); });
        row.addEventListener("pointerleave", () => preview());
        row.setAttribute("aria-pressed", "false");
        // A cut inside the network says more than one of the two ends
        if (!states.has(block) && !(kind === "cuts" && state.set.length < 2)) {
          states.set(block, state);
          row.setAttribute("aria-pressed", "true");
        }
        return row;
      });
      command.nextSibling.replaceWith(...lines.flatMap((l, i) => (i ? ["\n", l] : [l])));
    }
    if (shared) continue;
    const both = div("both");
    block.replaceWith(both);
    both.append(figure, block);
    refresh(block);
  }

  // The panel goes with the section that docs.js has marked as current
  if (!panel) return;
  document.body.classList.add("with-maps");
  const heads = [...document.querySelectorAll("main h2[id]")];
  const sectionOf = (block) => heads.findLast((h) => h.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).id;
  const bySection = new Map(blocks.toReversed().map((b) => [sectionOf(b), b])) /* the first of each section */;
  const follow = () => {
    current = bySection.get(document.documentElement.dataset.section) || blocks[0];
    refresh(current);
    // The sign swings: something else hangs there now
    panel.querySelector(".hang").classList.add("swing");
  };
  addEventListener("section", follow);
  follow();
})();
