// DOM helpers and icons.
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...kids: Node[]) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...kids);
  return el;
}

const ICONS = {
  node: '<circle cx="8" cy="8" r="4.5"/>',
  link: '<circle cx="3" cy="13" r="1.8"/><circle cx="13" cy="3" r="1.8"/><path d="M4.4 11.6 11.6 4.4"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  minus: '<path d="M3 8h10"/>',
  fit: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  fold: '<path d="M2.5 2.5h11v11h-11zM6.5 2.5v11M11.5 6 9.5 8l2 2"/>',
  unfold: '<path d="M2.5 2.5h11v11h-11zM6.5 2.5v11M9.5 6l2 2-2 2"/>',
  paths: '<circle cx="2.8" cy="12" r="1.8"/><circle cx="13.2" cy="4" r="1.8"/><path d="M4.6 12H8V4h3.4"/>',
  cuts: '<circle cx="2.8" cy="12" r="1.8"/><circle cx="13.2" cy="4" r="1.8"/><path d="M4.6 12H8v-1.2M8 5.2V4h3.4M3.6 3.6l8.8 8.8"/>',
  availability: '<circle cx="4.6" cy="4.6" r="2.1"/><circle cx="11.4" cy="11.4" r="2.1"/><path d="M12.6 3.4 3.4 12.6"/>',
  all: '<path d="M3 3h10v10H3zM3 3l10 10M13 3 3 13"/><g fill="currentColor"><circle cx="3" cy="3" r="1.3"/><circle cx="13" cy="3" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="13" cy="13" r="1.3"/></g>',
  to: '<path d="M1.5 8h12M9.5 4l4 4-4 4"/>',
  run: '<path d="M4 2.5v11L13.5 8z" fill="currentColor" stroke="none"/>',
  stop: '<path d="M3.5 3.5h9v9h-9z" fill="currentColor" stroke="none"/>',
  done: '<path d="m3 8.5 3.5 3.5L13 4.5"/>',
  fail: '<path d="M8 2.5v7M8 12v1.6"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.2v3.9M8 4.7v1.5"/>',
  left: '<path d="m10 4-4 4 4 4"/>',
  right: '<path d="m6 4 4 4-4 4"/>',
  table: '<path d="M2.5 2.5h11v11h-11zM2.5 6.2h11M2.5 9.8h11M8.5 2.5v11"/>',
  matrix: '<path d="M2.5 2.5h4.2v4.2H2.5zM9.3 2.5h4.2v4.2H9.3zM2.5 9.3h4.2v4.2H2.5zM9.3 9.3h4.2v4.2H9.3z"/>',
  list: '<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/>',
  up: '<path d="m4 10 4-4 4 4"/>',
  down: '<path d="m4 6 4 4 4-4"/>',
  long: '<path d="M4 2.5h8M4 13.5h8M5 2.5v2.2L8 8l3-3.3V2.5M5 13.5v-2.2L8 8l3 3.3v2.2"/>',
  chip: '<path d="M4.5 4.5h7v7h-7zM6.5 2v2.5M9.5 2v2.5M6.5 11.5V14M9.5 11.5V14M2 6.5h2.5M2 9.5h2.5M11.5 6.5H14M11.5 9.5H14"/>',
  page: '<path d="M2.5 3h11v10h-11zM2.5 6h11"/><path d="m6.5 8 3 3M9.5 8l-3 3"/>',
  branch: '<path d="M4 1.5v13"/><circle cx="4" cy="8" r="2.2" fill="currentColor"/><path d="M8.5 8H14"/>',
  out: '<path d="M7 3H3v10h10V9M9.5 2.5h4v4M13.5 2.5 7.5 8.5"/>',
  copy: '<path d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3"/>',
  cite: '<path d="M6.8 4C4.2 4.8 2.8 6.6 2.8 9.6M13.2 4c-2.6.8-4 2.6-4 5.6"/><g fill="currentColor"><circle cx="4.8" cy="10" r="2"/><circle cx="11.2" cy="10" r="2"/></g>',
  docs: '<path d="M8 4.2C6.4 3 4.4 2.7 1.8 2.8v9.6c2.6-.1 4.6.2 6.2 1.4 1.6-1.2 3.6-1.5 6.2-1.4V2.8C11.6 2.7 9.600 3 8 4.2zM8 4.2v9.6"/>',
  github: '<path fill="currentColor" stroke="none" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/>',
  trash: '<path d="M2.5 4.500h11M6 4.500V2.500h4v2M4 4.500l.6 9h6.800l.6-9M6.700 7v4M9.300 7v4"/>',
  terminal: '<path d="M2 3h12v10H2zM4.5 6l2 2-2 2M8.5 10h3"/>',
  undo: '<path d="M3 3v4h4"/><path d="M3.4 7A5.2 5.2 0 1 1 3 10"/>',
};
export function icon(name: keyof typeof ICONS) {
  const el = svg("svg", { viewBox: "0 0 16 16", class: "icon", "aria-hidden": "true" });
  el.innerHTML = ICONS[name];
  return el;
}

export function span(className: string, ...kids: (Node | string)[]) {
  const el = document.createElement("span");
  el.className = className;
  el.append(...kids);
  return el;
}

/// An icon and its number, centred on each other
export const fig = (kind: keyof typeof ICONS, text: string) => span("fig", icon(kind), span("t", text));

export function button(label: string, onclick: () => void, ...kids: Node[]) {
  const el = document.createElement("button");
  el.type = "button";
  el.title = label;
  el.setAttribute("aria-label", label);
  el.onclick = onclick;
  el.append(...kids);
  return el;
}
