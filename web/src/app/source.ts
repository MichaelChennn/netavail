// Where a topology is from, in the corner of the map, and how to cite it.
// The same sources as in README.md and crates/netavail-io/src/examples.rs.
import { button, icon, span } from "./dom";

type Source = { name: string; cite: string; url?: string; bibtex: string };

const SNDLIB: Source = {
  name: "SNDlib",
  cite: "S. Orlowski et al., “SNDlib 1.0—Survivable Network Design Library”, Networks 55(3), 2010",
  url: "https://sndlib.put.poznan.pl",
  bibtex: `@article{orlowski2010sndlib,
  title   = {{SNDlib} 1.0---Survivable Network Design Library},
  author  = {Orlowski, S. and Wess{\\"a}ly, R. and Pi{\\'o}ro, M. and Tomaszewski, A.},
  journal = {Networks},
  volume  = {55},
  number  = {3},
  pages   = {276--286},
  year    = {2010}
}`,
};
const ZOO: Source = {
  name: "Topology Zoo",
  cite: "S. Knight et al., “The Internet Topology Zoo”, IEEE JSAC 29(9), 2011",
  bibtex: `@article{knight2011topologyzoo,
  title   = {The Internet Topology Zoo},
  author  = {Knight, S. and Nguyen, H. X. and Falkner, N. and Bowden, R. and Roughan, M.},
  journal = {IEEE Journal on Selected Areas in Communications},
  volume  = {29},
  number  = {9},
  pages   = {1765--1775},
  year    = {2011}
}`,
};
const PHY: Source = {
  name: "PhyNWInfo",
  cite: "S. K. Patri, Physical Network Information",
  url: "https://github.com/SaiPatri/PhyNWInfo",
  bibtex: `@misc{patri_phynwinfo,
  title        = {Physical Network Information},
  author       = {Patri, S. K.},
  howpublished = {\\url{https://github.com/SaiPatri/PhyNWInfo}}
}`,
};
export const SOURCES: Record<string, Source> = {
  Abilene: ZOO, HiberniaUk: ZOO,
  "dfn-bwin": SNDLIB, Germany_17: SNDLIB, Germany_50: SNDLIB, Nobel_EU: SNDLIB, polska: SNDLIB, zib54: SNDLIB,
  Austria_24: PHY, india35: PHY, "janos-us-ca": PHY, Norway: PHY, pioro40: PHY, Spain: PHY, Sweden: PHY, USA_26: PHY,
};

export function createSource(root: HTMLElement) {
  let open = false;
  let topology = "";
  addEventListener("pointerdown", (e) => open && !root.contains(e.target as Node) && toggle(), true);
  root.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !open) return;
    e.stopPropagation(); // It closes the card, not the run
    toggle();
  });

  function toggle() {
    open = !open;
    draw();
    root.querySelector<HTMLElement>(".tag")?.focus({ preventScroll: true });
  }

  function draw() {
    const source = SOURCES[topology];
    if (!source) return root.replaceChildren();
    const { name, cite, url, bibtex } = source;
    const tag = button(`Where ${topology} is from`, toggle, icon("cite"), span("t", name));
    tag.className = "tag";
    tag.setAttribute("aria-expanded", String(open));
    if (!open) return root.replaceChildren(tag);
    const acts = span("acts");
    if (url) {
      const link = document.createElement("a");
      Object.assign(link, { href: url, target: "_blank", rel: "noopener" });
      link.append(icon("out"), span("t", new URL(url).host));
      acts.append(link);
    }
    const said = span("t", "BibTeX");
    const copy = button("Copy the BibTeX entry", async () => {
      const done = await navigator.clipboard.writeText(bibtex).then(() => true, () => false);
      copy.firstChild!.replaceWith(icon(done ? "done" : "fail"));
      said.textContent = done ? "Copied" : "Not copied";
    }, icon("copy"), said);
    acts.append(copy);
    root.replaceChildren(span("from-card", span("title", topology), span("cite", cite), acts), tag);
  }

  return {
    set(name: string) {
      if (name === topology) return;
      [topology, open] = [name, false];
      draw();
    },
  };
}
