// Why a run failed, and what can be done about it.
import { button, icon, span } from "./dom";
import type { Asked } from "./runs";

type Failed = Pick<Asked, "topology" | "pair" | "choice" | "plan" | "probs" | "own" | "links"> & { error?: string };
type Tip = { icon: Parameters<typeof icon>[0]; text: string };
export type Advice = { title: string; why: string; tips: Tip[]; command?: string };

/// The same run on the command line. `ids`: the nodes' names in the topology file.
export function commandOf({ topology, pair: { from, to }, choice: { goal }, plan, probs, links }: Failed, ids: string[]) {
  const ends = from !== undefined && to !== undefined ? [ids[from], ids[to]] : [];
  const flags =
    goal === "availability"
      ? ["--algo", plan.availability!, ...(plan.cuts ? ["--cut-algo", plan.cuts] : []), "--p", String(probs.node), ...(links ? ["--link-prob", String(probs.link)] : [])]
      : ["--algo", plan[goal]!];
  return ["netavail", { paths: "paths", cuts: "cuts", availability: "avail" }[goal], topology, ...ends, ...flags].join(" ");
}

/// `some`: other pairs of the same run have a result.
export function advice(run: Failed, ids: string[], some = false): Advice {
  const hit = /more than (\d+) (sets|product terms)/.exec(run.error ?? "");
  if (!hit) return { title: "Something went wrong", why: run.error ?? "The page does not know why.", tips: [{ icon: "undo", text: "Reload the page and run it again" }] };
  const { plan, own, links } = run;
  const one = run.pair.from !== undefined;
  const where = some ? "Some pairs have" : one ? "This pair has" : "The pairs have";
  const what = hit[2] === "sets" ? (plan.cuts ? "path or cut sets" : "path sets") : "terms to add up";
  const single = [own.node, own.link].some((o) => Object.keys(o).length);
  const tips: Tip[] = [];
  if (links) tips.push({ icon: "link", text: "Set p of the links to 1: links that never fail make far fewer sets" });
  if (plan.availability && plan.cuts) tips.push({ icon: "availability", text: "Choose SDP: it needs no cut sets" });
  else if (plan.availability === "path_disjoint") tips.push({ icon: "availability", text: "Choose SDP: it often needs fewer terms" });
  tips.push({ icon: "terminal", text: "Use the command line: it has no limit, but can take hours or run out of memory" });
  if (plan.availability && single) tips.push({ icon: "table", text: "The command leaves out the p’s of single nodes and links" });
  return {
    title: "Too big for the browser",
    why: `${where} more than ${Number(hit[1]).toLocaleString("en")} ${what}. The page stops there to save memory.`,
    tips,
    command: commandOf(run, ids),
  };
}

function card({ title, why, tips, command }: Advice) {
  const el = span("card fail-card", span("head-line", icon("fail"), span("", title)), span("reason", why), ...tips.map((t) => span("why", icon(t.icon), span("", t.text))));
  if (!command) return el;
  const copy = button("Copy the command", async () => {
    const done = await navigator.clipboard.writeText(command).then(() => true, () => false);
    copy.replaceChildren(icon(done ? "done" : "fail"));
  }, icon("copy"));
  const install = document.createElement("a");
  Object.assign(install, { href: "./docs/installation/", target: "_blank", rel: "noopener" });
  install.append(icon("docs"), span("t", "Install the command line"));
  el.append(span("command", span("code", command), copy), install);
  return el;
}

/// The mark of a failed run. Its card stays while the pointer is on either, so that the command
/// can be copied.
export function failMark(text: string, what: () => Advice) {
  let hide = () => {};
  let leaving = 0;
  const stay = () => clearTimeout(leaving);
  const leave = () => {
    stay();
    leaving = window.setTimeout(() => hide(), 250);
  };
  const show = () => {
    stay();
    if (mark.getAttribute("aria-expanded") === "true") return;
    const el = card(what());
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", "Why it failed");
    mark.after(el); // Next in the order of the Tab key
    mark.setAttribute("aria-expanded", "true");
    const at = mark.getBoundingClientRect();
    const below = at.bottom + 8 + el.offsetHeight < innerHeight - 8;
    el.style.left = `${Math.min(Math.max(at.x + at.width / 2 - el.offsetWidth / 2, 8), innerWidth - el.offsetWidth - 8)}px`;
    el.style.top = `${Math.max(8, below ? at.bottom + 8 : at.top - 8 - el.offsetHeight)}px`;
    el.onpointerenter = stay;
    el.onpointerleave = leave;
    const outside = (e: Event) => !el.contains(e.target as Node) && !mark.contains(e.target as Node) && hide();
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation(); // It closes the card, not the run
      if (el.contains(document.activeElement)) mark.focus();
      hide();
    };
    addEventListener("pointerdown", outside, true);
    addEventListener("focusin", outside);
    addEventListener("keydown", escape, true);
    hide = () => {
      hide = () => {};
      stay();
      removeEventListener("pointerdown", outside, true);
      removeEventListener("focusin", outside);
      removeEventListener("keydown", escape, true);
      el.remove();
      mark.setAttribute("aria-expanded", "false");
    };
  };
  const mark = button(`${text}: why, and what to do`, show, icon("fail"), span("t", text));
  mark.className = "fail-mark";
  mark.removeAttribute("title");
  mark.setAttribute("aria-expanded", "false");
  mark.onpointerenter = show;
  mark.onpointerleave = leave;
  return mark;
}
