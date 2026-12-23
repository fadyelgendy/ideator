import "@fontsource-variable/jetbrains-mono";
import "@xterm/xterm/css/xterm.css";
import "./style.css";
import { openSearchPanel } from "@codemirror/search";
import { EditorView } from "@codemirror/view";
import { api, on, type State } from "./api";
import * as ed from "./editor";
import { onGitChange, refreshGit, status } from "./git";
import { openPalette, type Item } from "./palette";
import { focusSearch, initSearch, resetSearch } from "./search";
import * as term from "./terminal";
import { newEntry, refreshTree, resetTree, watchedDirs } from "./tree";
import { $, glyph, h, isMac, keys, prompt, report } from "./ui";

let state: State = { folder: "", name: "", theme: "dark", fontSize: 14 };
type ViewName = "files" | "search" | "git";
let sideView: ViewName = "files";
let sideOpen = true;

// ---------- layout ----------

function showView(name: ViewName) {
  sideView = name;
  sideOpen = true;
  layout();
}

function toggleView(name: ViewName) {
  if (sideOpen && sideView === name) { sideOpen = false; layout(); }
  else { showView(name); if (name === "search") focusSearch(); }
}

function layout() {
  $("#app").classList.toggle("no-side", !sideOpen);
  for (const v of ["files", "search", "git"]) $(`#view-${v}`).hidden = v !== sideView;
  renderRail();
}

function renderRail() {
  const item = (label: string, icon: string, pressed: boolean, run: () => void, badge = 0) =>
    h("button", {
      class: "rail-btn", title: label, "aria-label": label, "aria-pressed": String(pressed), html: icon, onclick: run,
    }, badge ? h("span", { class: "badge" }, badge > 99 ? "99+" : String(badge)) : null);
  $("#rail").replaceChildren(
    item(`Files (${keys("Ctrl+Shift+E")})`, glyph.files, sideOpen && sideView === "files", () => toggleView("files")),
    item(`Search (${keys("Ctrl+Shift+F")})`, glyph.search, sideOpen && sideView === "search", () => toggleView("search")),
    item(`Source control (${keys("Ctrl+Shift+G")})`, glyph.git, sideOpen && sideView === "git", () => toggleView("git"), status.changes.length),
    h("span", { class: "grow" }),
    item("Terminal (Ctrl+`)", glyph.terminal, term.terminalVisible(), () => term.setVisible(!term.terminalVisible()) ),
    item("Switch light and dark", glyph.theme, false, toggleTheme),
  );
  // The rail button opens a first shell when the panel is empty.
  if (term.terminalVisible() && !$("#term-hosts").children.length) queueMicrotask(() => {
    if (term.terminalVisible() && !$("#term-hosts").children.length) term.newTerminal();
  });
}

function renderStatus() {
  const info = ed.cursorInfo();
  const dirty = ed.dirtyCount();
  $("#status").replaceChildren(
    status.repo ? h("button", { onclick: () => showView("git"), title: "Source control" },
      h("span", { html: glyph.git }), status.branch || "no commits yet") : h("span"),
    h("span", {}, dirty ? `${dirty} unsaved` : ""),
    h("span", { class: "grow" }),
    ...(info ? [`Line ${info.line}, column ${info.col}`, info.indent, info.eol, info.language].map((s) => h("span", {}, s)) : []),
  );
}

function renderWelcome() {
  const action = (label: string, shortcut: string, run: () => void) =>
    h("button", { onclick: run }, h("span", {}, label), h("kbd", {}, keys(shortcut)));
  $("#welcome").replaceChildren(h("div", { class: "welcome-box" },
    h("h1", {}, state.name || "Ideator"),
    h("p", { class: "muted" }, state.folder || "Open a folder to start editing."),
    h("div", { class: "actions" },
      action("Open folder", "Ctrl+O", openFolder),
      state.folder ? action("Go to file", "Ctrl+P", quickOpen) : null,
      state.folder ? action("Search in files", "Ctrl+Shift+F", () => { showView("search"); focusSearch(); }) : null,
      action("Open terminal", "Ctrl+`", term.toggleTerminal),
      action("All commands", "Ctrl+Shift+P", commandPalette),
    )));
}

// ---------- preferences ----------

function applyPreferences() {
  document.documentElement.dataset.theme = state.theme;
  ed.setFontSize(state.fontSize);
  term.styleTerminals(state.fontSize);
}
function savePreferences() {
  applyPreferences();
  api.setPreferences(state.theme, state.fontSize).catch(report);
}
function toggleTheme() {
  state.theme = state.theme === "dark" ? "light" : "dark";
  savePreferences();
}
function zoom(step: number) {
  state.fontSize = step ? Math.min(28, Math.max(10, state.fontSize + step)) : 14;
  savePreferences();
}

// ---------- folder ----------

async function useFolder(next: State) {
  state = next;
  document.title = state.name ? `${state.name} - Ideator` : "Ideator";
  resetSearch();
  renderWelcome();
  applyPreferences();
  await resetTree(state.name);
  await refresh();
}

let opening = false;
async function openFolder() {
  if (opening) return;
  opening = true;
  try {
    const path = await api.pickFolder().catch(() => prompt("Open folder", state.folder, "/full/path/to/project"));
    if (!path || !(await ed.closeAll())) return;
    term.closeAllTerminals();
    await useFolder(await api.openFolder(path));
  } catch (e) { report(e); }
  finally { opening = false; }
}

let refreshing = false, again = false;
async function refresh() {
  if (refreshing) { again = true; return; }
  refreshing = true;
  do {
    again = false;
    await Promise.all([refreshTree(), refreshGit(state.folder), ed.refreshFromDisk()]).catch(report);
    await api.watch(watchedDirs()).catch(report);
  } while (again);
  refreshing = false;
}

// ---------- commands ----------

async function quickOpen() {
  if (!state.folder) return openFolder();
  try {
    const files = await api.allFiles();
    openPalette("Go to file", files.map((p) => {
      const i = p.lastIndexOf("/");
      return { label: p.slice(i + 1), detail: i > 0 ? p.slice(0, i) : "", icon: true, run: () => ed.openFile(p) };
    }), "No file matches");
  } catch (e) { report(e); }
}

function editorView() {
  const dom = document.querySelector<HTMLElement>("#editor:not([hidden]) .cm-editor");
  return dom ? EditorView.findFromDOM(dom) : null;
}

function commands(): { label: string; key?: string; run: () => void }[] {
  return [
    { label: "Open folder", key: "Ctrl+O", run: openFolder },
    { label: "Go to file", key: "Ctrl+P", run: quickOpen },
    { label: "Save", key: "Ctrl+S", run: () => ed.save() },
    { label: "Save all", run: ed.saveAll },
    { label: "New file", key: "Ctrl+N", run: () => newEntry(false) },
    { label: "New folder", run: () => newEntry(true) },
    { label: "Close tab", key: "Ctrl+W", run: () => ed.closeTab() },
    { label: "Find and replace in file", key: "Ctrl+F", run: () => { const v = editorView(); if (v) openSearchPanel(v); } },
    { label: "Search in files", key: "Ctrl+Shift+F", run: () => { showView("search"); focusSearch(); } },
    { label: "Show source control", key: "Ctrl+Shift+G", run: () => showView("git") },
    { label: "Show files", key: "Ctrl+Shift+E", run: () => showView("files") },
    { label: "Toggle sidebar", key: "Ctrl+B", run: () => { sideOpen = !sideOpen; layout(); } },
    { label: "Toggle terminal", key: "Ctrl+`", run: term.toggleTerminal },
    { label: "New terminal", key: "Ctrl+Shift+`", run: term.newTerminal },
    { label: "Switch light and dark theme", run: toggleTheme },
    { label: "Increase font size", key: "Ctrl+=", run: () => zoom(1) },
    { label: "Decrease font size", key: "Ctrl+-", run: () => zoom(-1) },
    { label: "Reset font size", key: "Ctrl+0", run: () => zoom(0) },
  ];
}

function commandPalette() {
  openPalette("Run a command", commands().map((c): Item => ({
    label: c.label, detail: c.key ? keys(c.key) : "", run: c.run,
  })));
}

window.addEventListener("keydown", (e) => {
  if (!$("#overlay").hidden) return;
  if (e.ctrlKey && e.key === "Tab") { e.preventDefault(); return ed.cycle(e.shiftKey ? -1 : 1); }
  const inTerminal = !!(e.target as HTMLElement).closest?.(".xterm");
  if (e.ctrlKey && e.code === "Backquote") {
    e.preventDefault();
    e.stopPropagation();
    return e.shiftKey ? void term.newTerminal() : term.toggleTerminal();
  }
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (!mod || e.altKey) return;
  // Leave plain Ctrl keys (Ctrl+P, Ctrl+W ...) to the shell.
  if (inTerminal && !isMac && !e.shiftKey) return;
  const k = e.key.toLowerCase();
  const shifted: Record<string, () => void> = {
    p: commandPalette,
    f: () => { showView("search"); focusSearch(window.getSelection()?.toString().split("\n")[0]); },
    g: () => showView("git"),
    e: () => showView("files"),
  };
  const plain: Record<string, () => void> = {
    p: quickOpen, s: () => ed.save(), o: openFolder, n: () => newEntry(false),
    w: () => ed.closeTab(), b: () => { sideOpen = !sideOpen; layout(); },
    "=": () => zoom(1), "-": () => zoom(-1), "0": () => zoom(0),
  };
  const run = (e.shiftKey ? shifted[k] : plain[k]) ?? (k === "+" ? () => zoom(1) : undefined);
  if (!run) return;
  e.preventDefault();
  e.stopPropagation();
  run();
}, true);

// ---------- resizing ----------

function splitter(handle: HTMLElement, prop: string, size: (e: PointerEvent) => number, min: number, max: () => number) {
  handle.addEventListener("pointerdown", (down) => {
    handle.setPointerCapture(down.pointerId);
    const move = (e: PointerEvent) =>
      document.documentElement.style.setProperty(prop, `${Math.min(max(), Math.max(min, size(e)))}px`);
    const up = () => { handle.removeEventListener("pointermove", move); term.fitTerminal(); };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
  });
}

// ---------- start ----------

async function start() {
  initSearch();
  term.initTerminal();
  splitter($("#split-side"), "--side", (e) => e.clientX - $("#rail").offsetWidth, 180, () => innerWidth / 2);
  splitter($("#split-term"), "--term", (e) => $("#main").getBoundingClientRect().bottom - e.clientY, 100,
    () => $("#main").clientHeight - 120);
  ed.onEditorChange(renderStatus);
  onGitChange(() => { renderRail(); renderStatus(); });
  term.onTerminalToggle(renderRail);
  on("fs:changed", refresh);
  window.addEventListener("focus", refresh);
  window.addEventListener("ideator:refresh", refresh);
  // Commits made in the terminal touch files we may not be watching.
  setInterval(() => { if (document.visibilityState === "visible" && state.folder) refreshGit(state.folder); }, 4000);
  window.addEventListener("contextmenu", (e) => {
    if (!(e.target as HTMLElement).closest("input, .cm-content")) e.preventDefault();
  });
  layout();
  renderStatus();
  await document.fonts.load('14px "JetBrains Mono Variable"').catch(() => {});
  await useFolder(await api.getState());
}

start().catch((e) => { report(e); console.error(e); });

