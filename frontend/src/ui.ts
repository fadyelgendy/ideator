// Small DOM helpers, modal dialogs and toasts.
export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

type Attrs = Record<string, unknown>;
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Attrs = {}, ...children: (Node | string | null | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "html") el.innerHTML = v as string; // only ever used with our own SVG strings
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

export const isMac = /Mac/i.test(navigator.platform);
export const keys = (s: string) =>
  isMac ? s.replace("Ctrl+", "⌘").replace("Shift+", "⇧") : s;

const svg = (d: string) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const glyph = {
  files: svg('<path d="M3 6.5A1.5 1.5 0 0 1 4.500 5h4l2 2.500h9A1.500 1.500 0 0 1 21 9v8.500a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500z"/>'),
  search: svg('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.500-4.500"/>'),
  git: svg('<circle cx="6" cy="6" r="2.200"/><circle cx="6" cy="18" r="2.200"/><circle cx="18" cy="9" r="2.200"/><path d="M6 8.200v7.600M18 11.200c0 4-6 3-11 5"/>'),
  terminal: svg('<rect x="3" y="4.500" width="18" height="15" rx="2"/><path d="m7 9.500 3 2.500-3 2.500M12.500 15H17"/>'),
  theme: svg('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  newFolder: svg('<path d="M3 6.500A1.500 1.500 0 0 1 4.500 5h4l2 2.500h9A1.500 1.500 0 0 1 21 9v8.500a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500zM12 11v5M9.500 13.500h5"/>'),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2 6M20 5v6h-6"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  chevron: svg('<path d="m9 6 6 6-6 6"/>'),
};

export function toast(message: string) {
  const t = h("div", { class: "toast" }, message);
  $("#toasts").append(t);
  setTimeout(() => t.remove(), 6000);
}
export const errorText = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^RuntimeError:\s*/, "");
export const report = (e: unknown) => toast(errorText(e));

let dismiss: (() => void) | null = null;
export function openOverlay(content: HTMLElement, onDismiss: () => void) {
  dismiss?.();
  const overlay = $("#overlay");
  const before = document.activeElement as HTMLElement | null;
  overlay.replaceChildren(content);
  overlay.hidden = false;
  const close = () => {
    dismiss = null;
    overlay.hidden = true;
    overlay.replaceChildren();
    before?.focus();
  };
  dismiss = () => { close(); onDismiss(); };
  overlay.onmousedown = (e) => { if (e.target === overlay) dismiss?.(); };
  overlay.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); dismiss?.(); } };
  return close;
}

/** A button dialog. Resolves with the chosen label, or "" when dismissed. */
export function ask(title: string, message: string, buttons: string[]): Promise<string> {
  return new Promise((resolve) => {
    const box = h("div", { class: "dialog", role: "dialog", "aria-label": title },
      h("h2", {}, title), h("p", {}, message));
    const row = h("div", { class: "row" });
    box.append(row);
    let close = () => {};
    for (const [i, label] of buttons.entries()) {
      row.append(h("button", {
        class: i === 0 ? "primary" : "",
        onclick: () => { close(); resolve(label); },
      }, label));
    }
    close = openOverlay(box, () => resolve(""));
    (row.lastChild as HTMLElement).focus(); // the safe choice is last
  });
}

/** A single text field. Resolves with null when dismissed. */
export function prompt(title: string, value = "", placeholder = ""): Promise<string | null> {
  return new Promise((resolve) => {
    const input = h("input", { value, placeholder, spellcheck: "false", "aria-label": title });
    let close = () => {};
    const box = h("form", {
      class: "dialog",
      onsubmit: (e: Event) => { e.preventDefault(); const v = input.value.trim(); close(); resolve(v || null); },
    }, h("h2", {}, title), input);
    close = openOverlay(box, () => resolve(null));
    input.focus();
    const dot = value.lastIndexOf(".");
    input.setSelectionRange(value.lastIndexOf("/") + 1, dot > 0 ? dot : value.length);
  });
}
