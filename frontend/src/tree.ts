// The file explorer. Folders load when first expanded.
import { api, type Entry } from "./api";
import { active, isDirty, openFile, onEditorChange, removed, renamed, tabs } from "./editor";
import { iconFor } from "./icons";
import { $, ask, glyph, h, prompt, report } from "./ui";

const expanded = new Set<string>();
const cache = new Map<string, Entry[]>();
let title = "";
let selected = "";
let version = 0;

const parent = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));

export function resetTree(name: string) {
  expanded.clear();
  cache.clear();
  title = name;
  selected = "";
  return refreshTree();
}

export const watchedDirs = () => {
  const open = tabs.filter((t) => t.kind === "file").map((t) => parent(t.path));
  return [...new Set([...expanded, ...open])];
};

export async function refreshTree() {
  if (!title) return render();
  const mine = ++version;
  const next = new Map<string, Entry[]>();
  await Promise.all(["", ...expanded].map(async (dir) => {
    try { next.set(dir, await api.listDir(dir)); }
    catch { expanded.delete(dir); }
  }));
  if (mine !== version) return; // a newer refresh has already started
  cache.clear();
  next.forEach((v, k) => cache.set(k, v));
  render();
}

async function toggle(dir: string) {
  if (!expanded.delete(dir)) {
    try { cache.set(dir, await api.listDir(dir)); expanded.add(dir); }
    catch (e) { report(e); }
  }
  render();
  api.watch(watchedDirs()).catch(report);
}

export async function newEntry(dir: boolean, base = "") {
  if (!title) return;
  const name = await prompt(dir ? "New folder" : "New file", base ? base + "/" : "",
    dir ? "folder name" : "file name, for example main.go");
  if (!name) return;
  try {
    await api.create(name, dir);
    for (let p = parent(name); p; p = parent(p)) expanded.add(p);
    if (dir) expanded.add(name);
    await refreshTree();
    if (!dir) await openFile(name);
  } catch (e) { report(e); }
}

async function rename(entry: Entry) {
  const to = await prompt("Rename or move", entry.path);
  if (!to || to === entry.path) return;
  try {
    await api.rename(entry.path, to);
    for (const d of [...expanded])
      if (d === entry.path || d.startsWith(entry.path + "/")) { expanded.delete(d); expanded.add(to + d.slice(entry.path.length)); }
    renamed(entry.path, to);
    await refreshTree();
  } catch (e) { report(e); }
}

async function destroy(entry: Entry) {
  const inside = tabs.filter((t) => isDirty(t) && (t.path === entry.path || t.path.startsWith(entry.path + "/")));
  const what = entry.dir ? `the folder ${entry.path} and everything in it` : entry.path;
  const note = inside.length ? " Unsaved changes will be lost too." : "";
  const choice = await ask("Delete permanently?",
    `This deletes ${what}. It does not go to the trash.${note}`, ["Delete", "Cancel"]);
  if (choice !== "Delete") return;
  try {
    await api.remove(entry.path);
    removed(entry.path);
    await refreshTree();
  } catch (e) { report(e); }
}

let menu: HTMLElement | null = null;
const closeMenu = () => { menu?.remove(); menu = null; };
window.addEventListener("click", closeMenu);
window.addEventListener("blur", closeMenu);
window.addEventListener("keydown", (e) => e.key === "Escape" && closeMenu());

function contextMenu(e: MouseEvent, entry: Entry | null) {
  e.preventDefault();
  e.stopPropagation();
  closeMenu();
  const base = entry ? (entry.dir ? entry.path : parent(entry.path)) : "";
  const item = (label: string, run: () => void) =>
    h("button", { role: "menuitem", onclick: () => { closeMenu(); run(); } }, label);
  menu = h("div", { class: "menu", role: "menu" },
    item("New file", () => newEntry(false, base)),
    item("New folder", () => newEntry(true, base)),
    entry && item("Rename or move", () => rename(entry)),
    entry && item("Copy relative path", () => navigator.clipboard.writeText(entry.path).catch(report)),
    entry && item("Delete", () => destroy(entry)),
  );
  document.body.append(menu);
  menu.style.left = `${Math.min(e.clientX, innerWidth - menu.offsetWidth - 8)}px`;
  menu.style.top = `${Math.min(e.clientY, innerHeight - menu.offsetHeight - 8)}px`;
}

function rows(dir: string, depth: number, out: HTMLElement[]) {
  for (const entry of cache.get(dir) ?? []) {
    const open = entry.dir && expanded.has(entry.path);
    const activate = () => {
      selected = entry.path;
      if (entry.dir) toggle(entry.path);
      else openFile(entry.path);
    };
    out.push(h("div", {
      class: `node${entry.path === selected ? " selected" : ""}`,
      role: "treeitem", tabindex: "0", "data-path": entry.path,
      "aria-expanded": entry.dir ? String(open) : false,
      style: `--depth:${depth}`,
      onclick: activate,
      oncontextmenu: (e: MouseEvent) => contextMenu(e, entry),
      onkeydown: (e: KeyboardEvent) => {
        const el = e.currentTarget as HTMLElement;
        if (e.key === "Enter") activate();
        else if (e.key === "ArrowDown") (el.nextElementSibling as HTMLElement | null)?.focus();
        else if (e.key === "ArrowUp") (el.previousElementSibling as HTMLElement | null)?.focus();
        else if (entry.dir && (e.key === (open ? "ArrowLeft" : "ArrowRight"))) toggle(entry.path);
        else if (e.key === "F2") rename(entry);
        else if (e.key === "Delete") destroy(entry);
        else return;
        e.preventDefault();
      },
    },
      h("span", { class: `twist${open ? " open" : ""}`, html: entry.dir ? glyph.chevron : "" }),
      iconFor(entry.name, entry.dir, open),
      h("span", { class: "name" }, entry.name),
    ));
    if (open) rows(entry.path, depth + 1, out);
  }
}

function render() {
  const host = $("#view-files");
  const scroll = host.querySelector(".tree")?.scrollTop ?? 0;
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.path;
  const out: HTMLElement[] = [];
  rows("", 0, out);
  const button = (label: string, icon: string, run: () => void) =>
    h("button", { class: "icon-btn", title: label, "aria-label": label, html: icon, onclick: run });
  const tree = h("div", { class: "tree", role: "tree", oncontextmenu: (e: MouseEvent) => title && contextMenu(e, null) }, ...out);
  host.replaceChildren(
    h("header", { class: "side-head" }, h("h2", {}, title || "No folder open"),
      title ? button("New file", glyph.plus, () => newEntry(false)) : null,
      title ? button("New folder", glyph.newFolder, () => newEntry(true)) : null,
      title ? button("Refresh", glyph.refresh, () => refreshTree()) : null),
    tree,
  );
  tree.scrollTop = scroll;
  if (focused) host.querySelector<HTMLElement>(`[data-path="${CSS.escape(focused)}"]`)?.focus();
}

// Keep the tree selection on the file being edited.
onEditorChange(() => {
  if (active?.kind !== "file" || active.path === selected) return;
  selected = active.path;
  let missing = false;
  for (let p = parent(selected); p; p = parent(p))
    if (!expanded.has(p)) { expanded.add(p); missing = true; }
  if (missing) refreshTree().then(() => api.watch(watchedDirs()).catch(report));
  else render();
});

