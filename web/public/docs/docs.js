// netavail docs: the theme button, the phone menu, the current page's sections on the rail,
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
  const rail = $(".rail");
  const menu = $(".menu");
  const open = (on) => { rail.classList.toggle("open", on); menu.setAttribute("aria-expanded", String(on)); };
  menu.addEventListener("click", () => open(!rail.classList.contains("open")));

  // The page's sections, one per h2.
  const heads = [...document.querySelectorAll("main h2[id]")];
  const label = (h) => h.dataset.toc || h.textContent.replace(/ #$/, "");
  const link = (h) => {
    const a = document.createElement("a");
    a.href = "#" + h.id;
    a.textContent = label(h);
    a.addEventListener("click", () => open(false));
    const li = document.createElement("li");
    li.append(a);
    return li;
  };
  const links = new Map(); // h2 id -> its link on the left
  const add = (id, li) => { links.set(id, [...(links.get(id) || []), li.firstChild]); return li; };

  // Left: the current page opens into its h2s.
  const here = $(".pages a[aria-current]");
  if (here) {
    const ol = document.createElement("ol");
    ol.className = "branch";
    for (const h of heads) ol.append(add(h.id, link(h)));
    here.parentElement.append(ol);
  }
  // The current section is the one whose heading last passed a line near the top. Close to the
  // end of the page that line moves down, so that the last sections get their turn too.
  // A section the reader asked for stays current until they scroll themselves: a short one may
  // stop below the line, or have the next heading above it.
  let ticking = false;
  let asked;
  let current;
  const update = () => {
    ticking = false;
    if (!heads.length) return;
    const end = document.documentElement.scrollHeight - innerHeight;
    const start = Math.max(0, end - innerHeight);
    const near = end > start ? Math.max(0, (scrollY - start) / (end - start)) : 0;
    const y = 120 + (innerHeight - 120) * near;
    const sec = asked || heads.findLast((h) => h.getBoundingClientRect().top <= y) || heads[0];
    if (sec === current) return;
    current = sec;
    for (const [id, as] of links) for (const a of as) a.classList.toggle("on", id === sec.id);
    // keep the current entry in view when a list is taller than the screen
    for (const a of links.get(sec.id) || []) {
      const box = a.closest(".pages");
      const top = a.offsetTop;
      if (top < box.scrollTop + 80 || top > box.scrollTop + box.clientHeight - 80) box.scrollTop = top - box.clientHeight / 3;
    }
    root.dataset.section = sec.id;
    dispatchEvent(new Event("section"));
  };
  const ask = (hash) => {
    const target = hash.length > 1 && document.getElementById(decodeURIComponent(hash.slice(1)));
    // An option or an h3 belongs to the last h2 before it
    asked = target ? heads.findLast((h) => h === target || h.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) : undefined;
    current = undefined; // the same section again brings its figure back
    update();
  };
  const release = () => { asked = undefined; };
  addEventListener("wheel", release, { passive: true });
  addEventListener("touchmove", release, { passive: true });
  addEventListener("keydown", (e) => { if (/^(Arrow|Page|Home|End| )/.test(e.key)) release(); });
  // The scrollbar is outside the page's own width
  addEventListener("pointerdown", (e) => { if (e.clientX >= root.clientWidth) release(); });
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (a) ask(a.hash);
  });
  addEventListener("hashchange", () => ask(location.hash));
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener("resize", update);
  ask(location.hash);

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
    b.innerHTML = '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3"/></svg>';
    b.addEventListener("click", async () => {
      const text = cmds.map((c) => c.textContent.replace(/^(\$|PS>) /, "")).join("\n");
      try { await navigator.clipboard.writeText(text); } catch { return; }
      b.classList.add("done");
      setTimeout(() => b.classList.remove("done"), 1200);
    });
    pre.parentElement.append(b);
  }
})();
