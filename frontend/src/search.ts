// Search across every file in the folder.
import { api, type Match } from "./api";
import { openFile } from "./editor";
import { iconFor } from "./icons";
import { $, h, report } from "./ui";

let input: HTMLInputElement;
let results: HTMLElement;
let timer = 0;
let version = 0;

export function initSearch() {
  input = h("input", {
    placeholder: "Search in files", spellcheck: "false", "aria-label": "Search in files",
    oninput: () => { clearTimeout(timer); timer = window.setTimeout(run, 250); },
    onkeydown: (e: KeyboardEvent) => e.key === "Enter" && run(),
  });
  results = h("div", { class: "results" });
  $("#view-search").replaceChildren(
    h("header", { class: "side-head" }, h("h2", {}, "Search")), input, results);
}

export function resetSearch() {
  version++;
  input.value = "";
  results.replaceChildren();
}

export function focusSearch(seed = "") {
  if (seed) { input.value = seed; run(); }
  input.select();
  input.focus();
}

async function run() {
  clearTimeout(timer);
  const q = input.value, mine = ++version;
  if (!q) return results.replaceChildren();
  let found: Match[];
  try { found = await api.search(q); } catch (e) { return report(e); }
  if (mine !== version) return;
  const groups = new Map<string, Match[]>();
  for (const m of found) groups.set(m.path, [...(groups.get(m.path) ?? []), m]);
  const summary = !found.length ? `No results for “${q}”.`
    : `${found.length}${found.length >= 500 ? "+" : ""} results in ${groups.size} files`;
  results.replaceChildren(h("p", { class: "summary" }, summary), ...[...groups].map(([path, list]) => {
    const name = path.split("/").pop()!;
    return h("details", { open: true },
      h("summary", { title: path }, iconFor(name), h("span", { class: "name" }, name),
        h("span", { class: "dir" }, path.slice(0, -name.length - 1))),
      ...list.map((m) => h("button", { class: "match", onclick: () => openFile(m.path, m) },
        h("span", { class: "line" }, String(m.line)), highlight(m.text, q))));
  }));
}

function highlight(text: string, q: string) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  const span = h("span", { class: "text" });
  if (i < 0) span.append(text);
  else span.append(text.slice(0, i), h("mark", {}, text.slice(i, i + q.length)), text.slice(i + q.length));
  return span;
}
