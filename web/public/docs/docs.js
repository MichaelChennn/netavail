// netavail docs: the theme button, the phone menu, the current page's sections in the left nav,
// the current section highlighted while scrolling, and a copy button on each command.
(() => {
  const root = document.documentElement;
  const $ = (s) => document.querySelector(s);

  // Theme: follows the system until chosen; the choice is kept in localStorage.theme.
  let saved = null;
  try { saved = localStorage.getItem("theme"); } catch {}
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (!saved) root.dataset.theme = e.matches ? "dark" : "light";
  });
  $("#theme").addEventListener("click", () => {
    saved = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = saved;
    try { localStorage.setItem("theme", saved); } catch {}
  });
  const side = $(".side");
  $(".menu").addEventListener("click", () => side.classList.toggle("open"));

  // The page's sections, one per h2.
  const heads = [...document.querySelectorAll("main h2[id]")];
  const label = (h) => h.dataset.toc || h.textContent.replace(/ #$/, "");
  const link = (h) => {
    const a = document.createElement("a");
    a.href = "#" + h.id;
    a.textContent = label(h);
    if (h.dataset.cmd !== undefined) a.className = "cmd";
    const li = document.createElement("li");
    li.append(a);
    return li;
  };
  const links = new Map(); // h2 id -> its link on the left
  const add = (id, li) => { links.set(id, [...(links.get(id) || []), li.firstChild]); return li; };

  // Left: the current page opens into its h2s.
  const here = $(".side .nav a[aria-current]");
  if (here) {
    const ol = document.createElement("ol");
    for (const h of heads) ol.append(add(h.id, link(h)));
    here.parentElement.append(ol);
    here.parentElement.classList.add("open");
  }
  // The heading last scrolled past a line 25% down the screen is the current one.
  let ticking = false;
  const update = () => {
    ticking = false;
    if (!heads.length) return;
    const y = innerHeight * 0.25;
    let sec = heads[0];
    for (const h of heads) {
      if (h.getBoundingClientRect().top > y) break;
      sec = h;
    }
    if (innerHeight + scrollY >= document.body.scrollHeight - 2) sec = heads[heads.length - 1];
    for (const [id, as] of links) for (const a of as) a.classList.toggle("on", id === sec.id);
    // keep the current entry in view when a list is taller than the screen
    for (const a of links.get(sec.id)) {
      const box = a.closest(".side");
      const top = a.offsetTop;
      if (top < box.scrollTop + 80 || top > box.scrollTop + box.clientHeight - 80) box.scrollTop = top - box.clientHeight / 3;
    }
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener("resize", update);
  update();

  // Tabs: picking one picks the tab of the same name in every group on the page.
  const groups = [...document.querySelectorAll(".tabs")];
  const pick = (name) => {
    for (const g of groups) {
      const tabs = [...g.querySelector(".tab-list").children];
      const i = Math.max(0, tabs.findIndex((t) => t.textContent === name));
      tabs.forEach((t, j) => t.setAttribute("aria-selected", String(i === j)));
      [...g.querySelectorAll(":scope>.tab-panel")].forEach((p, j) => { p.hidden = i !== j; });
    }
  };
  for (const t of document.querySelectorAll(".tab-list>button")) t.addEventListener("click", () => pick(t.textContent));
  if (groups.length) pick(groups[0].querySelector(".tab-list>button").textContent);

  // Copy: the block's commands, without the prompt and the output.
  for (const pre of document.querySelectorAll("pre")) {
    const cmds = [...pre.querySelectorAll(".c")];
    if (!cmds.length) continue;
    const b = document.createElement("button");
    b.className = "copy";
    b.setAttribute("aria-label", "Copy the command");
    b.title = "Copy the command";
    b.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    b.addEventListener("click", async () => {
      const text = cmds.map((c) => c.textContent.replace(/^(\$|PS>) /, "")).join("\n");
      try { await navigator.clipboard.writeText(text); } catch { return; }
      b.classList.add("done");
      setTimeout(() => b.classList.remove("done"), 1200);
    });
    pre.parentElement.append(b);
  }
})();
