// The list of topologies at the left, each with a small picture of it. Folded, only the
// pictures stay.
import { button, icon, span, svg } from "./dom";
import { fit } from "./layout";
import * as settings from "./settings";
import type { Topology } from "./topologies";

export type ListHost = {
  /// A row was pressed.
  open(i: number): void;
  /// The list has another width.
  resized(): void;
};

function thumb(t: Topology) {
  const [w, h, dot] = [44, 38, 1.6];
  const xy = fit(settings.moved(t.name, t.nodes).get() ?? t.xy, { x: 3, y: 3, w: w - 6, h: h - 6 });
  const at = (i: number) => xy[i].map((v) => v.toFixed(1)).join();
  return svg(
    "svg",
    { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: "thumb", "aria-hidden": "true" },
    svg("path", { d: t.links.map(([a, b]) => `M${at(a)}L${at(b)}`).join("") }),
    ...xy.map(([x, y]) => svg("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: dot })),
  );
}

export function createList(root: HTMLElement, fold: HTMLButtonElement, topologies: Topology[], host: ListHost) {
  let folded = settings.folded.get() ?? false;
  let current = 0;
  const rows = topologies.map((t, i) => {
    const counts = span("counts", icon("node"), String(t.nodes), icon("link"), String(t.edges));
    return button(t.name, () => host.open(i), thumb(t), span("name", t.name), counts);
  });
  root.replaceChildren(...rows);

  const reveal = () => rows[current].scrollIntoView({ block: "nearest" });

  function drawFold() {
    document.documentElement.classList.toggle("folded", folded);
    fold.title = folded ? "Show the list" : "Fold the list";
    fold.setAttribute("aria-label", fold.title);
    fold.setAttribute("aria-expanded", String(!folded));
    fold.replaceChildren(icon(folded ? "unfold" : "fold"));
  }

  function toggle() {
    folded = !folded;
    settings.folded.set(folded);
    drawFold();
    reveal();
    host.resized();
  }
  fold.onclick = toggle;
  drawFold();

  return {
    toggle,
    /// Matches #gallery in list.css
    width: () => (folded ? 72 : 288),
    /// Yellow is what the map shows.
    mark(i: number) {
      const focused = root.contains(document.activeElement);
      current = i;
      rows.forEach((row, k) => {
        row.classList.toggle("here", k === i);
        if (k === i) row.setAttribute("aria-current", "true");
        else row.removeAttribute("aria-current");
      });
      reveal();
      if (focused) rows[i].focus({ preventScroll: true });
    },
    /// The nodes of a topology were moved.
    redraw: (i: number) => rows[i].querySelector(".thumb")!.replaceWith(thumb(topologies[i])),
  };
}
