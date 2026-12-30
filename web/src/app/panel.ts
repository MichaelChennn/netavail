// A panel under a button. One is open at a time; Escape, or a press or focus elsewhere,
// closes it.
import { button } from "./dom";

let close: (() => void) | undefined;

export const panelOpen = () => close !== undefined;
export const closePanel = () => close?.();

export type Panel = {
  /// Its button
  by: HTMLButtonElement;
  /// Holds the button and, while it is open, the panel
  cell: HTMLElement;
  body: HTMLElement;
  /// Gets the focus
  first?: HTMLElement;
  /// Other elements that can be used while it stays open
  also?(el: Element): boolean;
  closed?(): void;
};

/// Opens a panel, or closes it if it is the one that is open.
export function togglePanel({ by, cell, body, first, also, closed }: Panel) {
  const wasOpen = by.getAttribute("aria-expanded") === "true";
  closePanel();
  if (wasOpen) return;
  const outside = (e: Event) => {
    const at = e.target;
    if (at instanceof Element && (cell.contains(at) || also?.(at))) return;
    closePanel();
  };
  const escape = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    closePanel();
    by.focus();
  };
  // Keys typed here are not the page's shortcuts
  body.addEventListener("keydown", (e) => e.key !== "Escape" && e.stopPropagation());
  window.addEventListener("pointerdown", outside, true);
  window.addEventListener("focusin", outside);
  window.addEventListener("keydown", escape);
  close = () => {
    close = undefined;
    window.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("focusin", outside);
    window.removeEventListener("keydown", escape);
    closed?.();
    body.remove();
    by.setAttribute("aria-expanded", "false");
  };
  body.classList.add("menu");
  by.setAttribute("aria-expanded", "true");
  cell.append(body);
  first?.focus({ preventScroll: true });
}

/// A button that opens a panel, also with the down arrow.
export function opener(className: string, open: () => void) {
  const el = button("", open);
  el.className = className;
  el.setAttribute("aria-haspopup", "true");
  el.setAttribute("aria-expanded", "false");
  el.addEventListener("keydown", (e) => {
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "ArrowDown") open();
  });
  return el;
}

/// Up and down move through a list of buttons; typing jumps to the row that starts with it.
export function listKeys(list: HTMLElement) {
  let typed = "";
  let timer = 0;
  list.addEventListener("keydown", (e) => {
    const items = [...list.querySelectorAll<HTMLButtonElement>("button:not(:disabled, .info)")];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") items[(i + 1) % items.length].focus();
    else if (e.key === "ArrowUp") items[(i - 1 + items.length) % items.length].focus();
    else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      clearTimeout(timer);
      timer = window.setTimeout(() => (typed = ""), 700);
      typed += e.key.toLowerCase();
      items.find((b) => b.textContent!.toLowerCase().startsWith(typed))?.focus();
    } else return;
    e.preventDefault();
  });
}
