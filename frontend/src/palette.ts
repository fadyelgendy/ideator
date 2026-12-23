// Quick open and the command palette share one list.
import { iconFor } from "./icons";
import { h, openOverlay } from "./ui";

export interface Item { label: string; detail?: string; icon?: boolean; run: () => void }

/** Subsequence match. Higher is better; null means no match. */
function score(query: string, text: string): number | null {
  const t = text.toLowerCase();
  const nameStart = t.lastIndexOf("/") + 1;
  let total = 0, at = 0, last = -2;
  // A run inside the file name should win over letters scattered in folders.
  const direct = t.indexOf(query, nameStart);
  if (direct >= 0) return 1000 - (direct - nameStart) - t.length / 100;
  for (const ch of query) {
    const i = t.indexOf(ch, at);
    if (i < 0) return null;
    total += i === last + 1 ? 8 : 1;
    if (i === 0 || "/_-. ".includes(t[i - 1])) total += 6;
    if (i >= nameStart) total += 3;
    last = i;
    at = i + 1;
  }
  return total - t.length / 100;
}

export function openPalette(placeholder: string, items: Item[], empty = "No matches") {
  let shown: Item[] = [];
  let index = 0;
  let close = () => {};
  const input = h("input", { placeholder, spellcheck: "false", "aria-label": placeholder, role: "combobox" });
  const list = h("div", { class: "palette-list", role: "listbox" });

  const pick = (item?: Item) => { if (item) { close(); item.run(); } };
  const mark = () => {
    [...list.children].forEach((c, i) => c.setAttribute("aria-selected", String(i === index)));
    list.children[index]?.scrollIntoView({ block: "nearest" });
  };
  const filter = () => {
    const q = input.value.toLowerCase().replace(/\s+/g, "");
    shown = !q ? items.slice(0, 60) : items
      .map((item) => ({ item, s: score(q, item.detail ? `${item.detail}/${item.label}` : item.label) }))
      .filter((x): x is { item: Item; s: number } => x.s !== null)
      .sort((a, b) => b.s - a.s).slice(0, 60).map((x) => x.item);
    index = 0;
    list.replaceChildren(...(shown.length ? shown.map((item, i) => h("div", {
      class: "option", role: "option",
      onclick: () => pick(item), onmousemove: () => { if (index !== i) { index = i; mark(); } },
    },
      item.icon ? iconFor(item.label) : null,
      h("span", { class: "label" }, item.label),
      item.detail ? h("span", { class: "detail" }, item.detail) : null,
    )) : [h("p", { class: "empty" }, empty)]));
    if (shown.length) mark();
  };

  input.addEventListener("input", filter);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") index = Math.min(index + 1, shown.length - 1);
    else if (e.key === "ArrowUp") index = Math.max(index - 1, 0);
    else if (e.key === "Enter") return pick(shown[index]);
    else return;
    e.preventDefault();
    mark();
  });
  close = openOverlay(h("div", { class: "palette" }, input, list), () => {});
  filter();
  input.focus();
}
