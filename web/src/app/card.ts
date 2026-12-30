// Animated explanations behind an info icon. Hovering plays them in a small
// card; a click opens them in the middle of the screen, to go through step by step.
import { CARDS, LINKS, NODES, type Board, type Card, type Frame } from "./cards";
import { button, icon, span, svg } from "./dom";

export { CARDS };

const FRAME_MS = 2000;

/// The network; its parts stay, so that colours can fade from one frame to the next.
function picture() {
  const links = LINKS.map((l) => {
    const [a, b] = [NODES[l[0]], NODES[l[1]]];
    const at = { x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
    return svg("g", { class: "edge" }, svg("line", { class: "casing", ...at }), svg("line", { class: "line", ...at }));
  });
  const nodes = Object.entries(NODES).map(([id, [x, y]]) => {
    const text = svg("text", { "text-anchor": "middle", "dominant-baseline": "central", y: 1 });
    text.textContent = id;
    return svg("g", { class: "node", transform: `translate(${x} ${y})` }, svg("circle", { class: "dot", r: 13 }), text);
  });
  const el = svg("svg", { viewBox: "0 4 240 116", class: "picture", "aria-hidden": "true" }, ...links, ...nodes);
  const show = ({ trail = "", also = "", out = "" }: Frame) => {
    LINKS.forEach((l, i) => {
      links[i].classList.toggle("in", trail.includes(l) || trail.includes(l[1] + l[0]));
      links[i].classList.toggle("no", [...l].some((n) => out.includes(n)));
    });
    Object.keys(NODES).forEach((id, i) => {
      nodes[i].classList.toggle("in", trail.includes(id) || also.includes(id));
      nodes[i].classList.toggle("no", out.includes(id));
    });
  };
  return { el, show };
}

const MARKS: Record<string, string> = { "*": "now", "+": "kept", "-": "dropped" };

/// "!1 !4 2": nodes, with a line over those that fail.
const words = (text: string) =>
  text.split(" ").flatMap((w, i) => [i ? " " : "", w.startsWith("!") ? span("down", w.slice(1)) : w]);

function board(rows: Board) {
  return rows.map((row) => {
    const label = row[0]?.endsWith(":") || row[0]?.endsWith("=") ? row[0] : undefined;
    const chips = row.slice(label ? 1 : 0).map((c) => {
      const mark = MARKS[c[0]];
      return span(`chip ${mark ?? ""}`, ...words(mark ? c.slice(1) : c));
    });
    return span("line-up", ...(label ? [span("row-name", ...words(label.replace(/:$/, "")))] : []), ...chips);
  });
}

/// Everything of a card but its frame: what it is, the picture, and the step it is at.
function content({ title, what, frames }: Card) {
  const pic = picture();
  const text = span("text");
  const data = span("board");
  // The tallest step sets the height, so that nothing jumps
  const rows = Math.max(...frames.map((f) => f.board?.length ?? 0));
  data.style.setProperty("--rows", String(rows));
  const dots = frames.map(() => span("step"));
  const steps = span("steps", ...dots);
  let at = 0;
  return {
    parts: [span("title", title), span("what-is", what), pic.el, text, ...(rows ? [data] : []), steps],
    steps,
    at: () => at,
    show(i: number) {
      at = i;
      const f = frames[i];
      pic.show(f);
      data.replaceChildren(...board(f.board ?? []));
      text.replaceChildren(...(f.good === undefined ? [] : [icon(f.good ? "done" : "close")]), f.text);
      text.classList.toggle("good", f.good === true);
      text.classList.toggle("bad", f.good === false);
      dots.forEach((d, k) => d.classList.toggle("now", k === i));
    },
  };
}

/// The card in the middle of the screen: arrows, dots or the keyboard go through the steps.
function open(card: Card) {
  const { frames } = card;
  const c = content(card);
  const dialog = document.createElement("dialog");
  dialog.className = "card big-card";
  dialog.tabIndex = -1;
  dialog.setAttribute("aria-label", card.title);
  const count = span("of");
  const go = (i: number) => {
    if (i < 0 || i >= frames.length) return;
    c.show(i);
    count.textContent = `${i + 1} / ${frames.length}`;
    back.disabled = i === 0;
    next.disabled = i === frames.length - 1;
    // A disabled button lets go of the focus, and the keys would reach the gallery
    if (!dialog.contains(document.activeElement) || (document.activeElement as HTMLButtonElement).disabled) dialog.focus();
  };
  const back = button("Previous step", () => go(c.at() - 1), icon("left"));
  const next = button("Next step", () => go(c.at() + 1), icon("right"));
  const shut = button("Close", () => dialog.close(), icon("close"));
  shut.className = "shut-card";
  [...c.steps.children].forEach((d, i) => ((d as HTMLElement).onclick = () => go(i)));
  c.parts.pop();
  dialog.append(shut, ...c.parts, span("pager", back, c.steps, count, next));
  dialog.addEventListener("keydown", (e) => {
    e.stopPropagation(); // Not the gallery's keys
    const to = { ArrowLeft: c.at() - 1, ArrowRight: c.at() + 1, Home: 0, End: frames.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  });
  dialog.addEventListener("click", (e) => {
    const box = dialog.getBoundingClientRect();
    const outside = e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    if (e.target === dialog && outside) dialog.close();
  });
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  go(0);
  dialog.showModal();
  dialog.focus();
}

/// An icon that plays its card while hovered or focused, and opens it on a click.
export function info(id: string) {
  const card = CARDS[id];
  let hide = () => {};
  const show = () => {
    hide();
    const c = content(card);
    const el = span("card", ...c.parts);
    c.show(0);
    const timer = setInterval(() => c.show((c.at() + 1) % card.frames.length), FRAME_MS);
    document.body.append(el);
    const at = icn.getBoundingClientRect();
    const left = Math.min(Math.max(at.x + at.width / 2 - el.offsetWidth / 2, 8), innerWidth - el.offsetWidth - 8);
    const below = at.bottom + 8 + el.offsetHeight < innerHeight - 8;
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(8, below ? at.bottom + 8 : at.top - 8 - el.offsetHeight)}px`;
    // In a menu it stands beside it, so that the other rows stay in sight
    const menu = icn.closest(".menu")?.getBoundingClientRect();
    if (menu) {
      const right = menu.right + 8 + el.offsetWidth < innerWidth;
      el.style.left = `${right ? menu.right + 8 : menu.left - 8 - el.offsetWidth}px`;
      el.style.top = `${Math.max(8, Math.min(menu.top, innerHeight - 8 - el.offsetHeight))}px`;
    }
    // The icon can leave the page under the pointer
    const gone = setInterval(() => !icn.isConnected && hide(), 200);
    hide = () => {
      clearInterval(timer);
      clearInterval(gone);
      el.remove();
      hide = () => {};
    };
  };
  const icn = button(`${card.title}: ${card.what}`, () => {
    hide();
    open(card);
  }, icon("info"));
  icn.className = "info";
  icn.removeAttribute("title");
  icn.onpointerenter = show;
  icn.onfocus = () => icn.matches(":focus-visible") && show();
  icn.onpointerleave = icn.onblur = () => hide();
  return icn;
}
