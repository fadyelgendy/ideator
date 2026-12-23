// Open tabs: files being edited and diffs being read.
import { indentWithTab } from "@codemirror/commands";
import { MergeView, unifiedMergeView } from "@codemirror/merge";
import { EditorState, Text } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { api, type Change, type Diff, type FileData } from "./api";
import { iconFor } from "./icons";
import { indentFor, languageFor } from "./languages";
import { editorTheme } from "./theme";
import { $, ask, errorText, glyph, h, report, toast } from "./ui";

interface FileTab {
  kind: "file"; path: string; state: EditorState; saved: Text; crlf: boolean;
  modTime: string; indent: string; scroll: number; stale: boolean;
}
interface DiffTab { kind: "diff"; path: string; change: Change; diff: Diff }
export type Tab = FileTab | DiffTab;

export const tabs: Tab[] = [];
export let active: Tab | null = null;
let view: EditorView | null = null;
let merge: { destroy(): void } | null = null;
let sideBySide = true;

type Listener = () => void;
const listeners: Listener[] = [];
export const onEditorChange = (fn: Listener) => listeners.push(fn);
const changed = () => listeners.forEach((fn) => fn());

export const isDirty = (t: Tab) => t.kind === "file" && !t.state.doc.eq(t.saved);
export const dirtyCount = () => tabs.filter(isDirty).length;
let lastDirty = 0;
function syncDirty() {
  const n = dirtyCount();
  if (n !== lastDirty) api.setDirty((lastDirty = n)).catch(report);
}

function makeState(path: string, content: string) {
  const indent = indentFor(path, content);
  const state = EditorState.create({
    doc: content,
    extensions: [
      basicSetup,
      keymap.of([indentWithTab]),
      indent.extension,
      languageFor(path).ext(),
      editorTheme,
      EditorView.updateListener.of((u) => {
        const tab = active;
        if (tab?.kind !== "file" || u.view !== view) return;
        tab.state = u.state;
        if (u.docChanged) { renderTabs(); syncDirty(); }
        if (u.docChanged || u.selectionSet) changed();
      }),
    ],
  });
  return { state, indent: indent.label };
}

function fileTab(f: FileData): FileTab {
  const made = makeState(f.path, f.content);
  return {
    kind: "file", path: f.path, ...made, saved: made.state.doc,
    crlf: f.crlf, modTime: f.modTime, scroll: 0, stale: false,
  };
}

export async function openFile(path: string, at?: { line: number; col: number; len: number }) {
  let tab = tabs.find((t) => t.kind === "file" && t.path === path);
  if (!tab) {
    try {
      const data = await api.readFile(path);
      // The same file may have been opened while we were reading it.
      tab = tabs.find((t) => t.kind === "file" && t.path === path);
      if (!tab) tabs.push((tab = fileTab(data)));
    } catch (e) {
      return toast(`Cannot open ${path}: ${errorText(e)}`);
    }
  }
  show(tab);
  if (at && view) {
    const line = view.state.doc.line(Math.min(at.line, view.state.doc.lines));
    const from = Math.min(line.from + at.col, line.to);
    view.dispatch({
      selection: { anchor: from, head: Math.min(from + at.len, line.to) },
      effects: EditorView.scrollIntoView(from, { y: "center" }),
    });
  }
}

export async function openDiff(change: Change) {
  try {
    const diff = await api.gitDiff(change);
    const same = (t: Tab) => t.kind === "diff" && t.path === change.path && t.change.staged === change.staged;
    let tab = tabs.find(same) as DiffTab | undefined;
    if (tab) Object.assign(tab, { change, diff });
    else {
      // One reusable diff tab keeps the tab bar short while reviewing.
      const i = tabs.findIndex((t) => t.kind === "diff");
      tab = { kind: "diff", path: change.path, change, diff };
      if (i >= 0) tabs[i] = tab;
      else tabs.push(tab);
    }
    show(tab);
  } catch (e) {
    report(e);
  }
}

function stash() {
  if (active?.kind === "file" && view) {
    active.state = view.state;
    active.scroll = view.scrollDOM.scrollTop;
  }
}

export function show(tab: Tab | null) {
  stash();
  active = tab;
  merge?.destroy();
  merge = null;
  const editor = $("#editor"), diff = $("#diff");
  editor.hidden = tab?.kind !== "file";
  diff.hidden = tab?.kind !== "diff";
  $("#welcome").hidden = !!tab;
  diff.replaceChildren();
  if (tab?.kind === "file") {
    view ??= new EditorView({ parent: editor });
    view.setState(tab.state);
    const top = tab.scroll;
    requestAnimationFrame(() => { if (active === tab && view) view.scrollDOM.scrollTop = top; });
    view.focus();
  } else if (tab) {
    renderDiff(tab, diff);
  }
  renderTabs();
  changed();
}

function renderDiff(tab: DiffTab, host: HTMLElement) {
  const { change, diff } = tab;
  const toggle = (label: string, value: boolean) =>
    h("button", {
      class: sideBySide === value ? "on" : "", "aria-pressed": String(sideBySide === value),
      onclick: () => { sideBySide = value; show(tab); },
    }, label);
  const where = change.staged ? "Staged: last commit compared with index" : "Not staged: index compared with your file";
  host.append(h("header", { class: "diff-bar" },
    h("span", { class: "diff-title" }, change.oldPath ? `${change.oldPath} → ${change.path}` : change.path),
    h("span", { class: "muted" }, change.code === "U" ? "New file, not tracked yet" : where),
    h("span", { class: "grow" }),
    h("div", { class: "segmented" }, toggle("Side by side", true), toggle("Inline", false)),
    change.code !== "D" && h("button", { class: "ghost", onclick: () => openRepoFile(change.path) }, "Open file"),
  ));
  const body = h("div", { class: "diff-body" });
  host.append(body);
  if (diff.note || diff.before === diff.after) {
    body.append(h("p", { class: "empty" }, diff.note || "The contents are identical. Only the name or file mode changed."));
    return;
  }
  const extensions = [
    lineNumbers(), languageFor(change.path).ext(), editorTheme,
    EditorState.readOnly.of(true), EditorView.editable.of(false),
  ];
  const collapseUnchanged = { margin: 3, minSize: 6 };
  if (sideBySide) {
    merge = new MergeView({
      a: { doc: diff.before, extensions }, b: { doc: diff.after, extensions },
      parent: body, collapseUnchanged,
    });
  } else {
    merge = new EditorView({
      parent: body, doc: diff.after,
      extensions: [...extensions, unifiedMergeView({ original: diff.before, mergeControls: false, collapseUnchanged })],
    });
  }
}

// Git paths are relative to the repository top, which may sit above the open folder.
let repoPrefix = "";
export const setRepoPrefix = (prefix: string) => (repoPrefix = prefix);
function openRepoFile(path: string) {
  if (!path.startsWith(repoPrefix)) return toast("That file is outside the open folder.");
  openFile(path.slice(repoPrefix.length));
}

export async function save(tab: Tab | null = active, force = false): Promise<boolean> {
  if (tab?.kind !== "file") return true;
  stash();
  const doc = tab.state.doc;
  try {
    const res = await api.saveFile(
      { path: tab.path, content: doc.toString(), crlf: tab.crlf, modTime: tab.modTime }, force);
    if (res.conflict) {
      const choice = await ask("This file changed on disk",
        `${tab.path} was modified by another program since you opened it.`,
        ["Overwrite", "Reload from disk", "Cancel"]);
      if (choice === "Overwrite") return save(tab, true);
      if (choice === "Reload from disk") await reload(tab);
      return false;
    }
    Object.assign(tab, { saved: doc, modTime: res.modTime, stale: false });
    renderTabs();
    syncDirty();
    return true;
  } catch (e) {
    toast(`Could not save ${tab.path}: ${errorText(e)}`);
    return false;
  }
}

export async function saveAll() {
  for (const t of tabs.filter(isDirty)) await save(t);
}

async function reload(tab: FileTab, data?: FileData) {
  data ??= await api.readFile(tab.path);
  const target = tab === active && view ? view.state : tab.state;
  // Replace the text rather than the state, so undo still works.
  const tr = target.update({
    changes: { from: 0, to: target.doc.length, insert: data.content },
    selection: { anchor: Math.min(target.selection.main.head, data.content.length) },
  });
  Object.assign(tab, { modTime: data.modTime, crlf: data.crlf, stale: false });
  tab.saved = tr.state.doc;
  if (tab === active && view) view.dispatch(tr);
  else tab.state = tr.state;
  renderTabs();
  syncDirty();
}

/** Pick up changes made outside the editor (terminal, git checkout, formatter). */
export async function refreshFromDisk() {
  for (const tab of [...tabs]) {
    if (tab.kind !== "file") continue;
    try {
      const data = await api.readFile(tab.path);
      if (data.modTime === tab.modTime) continue;
      if (!isDirty(tab)) await reload(tab, data);
      else if (!tab.stale) { tab.stale = true; renderTabs(); }
    } catch {
      if (!tab.stale) { tab.stale = true; renderTabs(); }
    }
  }
  if (active?.kind === "diff") {
    const tab = active;
    const diff = await api.gitDiff(tab.change).catch(() => null);
    if (diff && active === tab && JSON.stringify(diff) !== JSON.stringify(tab.diff)) {
      tab.diff = diff;
      show(tab);
    }
  }
}

function remove(tab: Tab) {
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  tabs.splice(i, 1);
  if (tab === active) {
    active = null;
    show(tabs[Math.min(i, tabs.length - 1)] ?? null);
  } else renderTabs();
  syncDirty();
}

export async function closeTab(tab: Tab | null = active) {
  if (!tab) return;
  if (isDirty(tab)) {
    const choice = await ask("Save changes?", `${tab.path} has unsaved changes.`, ["Save", "Discard", "Cancel"]);
    if (choice === "Save" ? !(await save(tab)) : choice !== "Discard") return;
  }
  remove(tab);
}

export async function closeAll(): Promise<boolean> {
  for (const t of [...tabs]) await closeTab(t);
  return tabs.length === 0;
}

export function renamed(from: string, to: string) {
  stash();
  for (const [i, t] of tabs.entries()) {
    if (t.kind !== "file" || (t.path !== from && !t.path.startsWith(from + "/"))) continue;
    const path = to + t.path.slice(from.length);
    // A new state picks up the right highlighting for the new extension.
    const next: FileTab = { ...t, path, ...makeState(path, t.state.doc.toString()) };
    tabs[i] = next;
    if (active === t) { active = null; show(next); }
  }
  renderTabs();
}

export function removed(path: string) {
  for (const t of [...tabs])
    if (t.kind === "file" && (t.path === path || t.path.startsWith(path + "/"))) remove(t);
}

export function cycle(step: number) {
  if (active && tabs.length > 1) show(tabs[(tabs.indexOf(active) + step + tabs.length) % tabs.length]);
}

export function setFontSize(px: number) {
  document.documentElement.style.setProperty("--editor-size", `${px}px`);
  view?.requestMeasure();
}

export function cursorInfo() {
  if (active?.kind !== "file") return null;
  const head = active.state.selection.main.head;
  const line = active.state.doc.lineAt(head);
  return {
    line: line.number, col: head - line.from + 1, indent: active.indent,
    eol: active.crlf ? "CRLF" : "LF", language: languageFor(active.path).name,
  };
}

function renderTabs() {
  const bar = $("#tabs");
  bar.replaceChildren(...tabs.map((tab) => {
    const name = tab.path.split("/").pop()!;
    const twin = tabs.some((o) => o !== tab && o.kind === tab.kind && o.path.split("/").pop() === name);
    const hint = twin ? tab.path.split("/").slice(-2, -1)[0] : "";
    const el = h("div", {
      class: `tab${tab === active ? " active" : ""}${isDirty(tab) ? " dirty" : ""}`,
      role: "tab", tabindex: "0", title: tab.path, "aria-selected": String(tab === active),
      onclick: () => tab !== active && show(tab),
      onkeydown: (e: KeyboardEvent) => e.key === "Enter" && show(tab),
      onauxclick: (e: MouseEvent) => e.button === 1 && closeTab(tab),
    },
      iconFor(name),
      h("span", { class: "tab-name" }, tab.kind === "diff" ? `${name} (diff)` : name),
      hint ? h("span", { class: "muted" }, hint) : null,
      tab.kind === "file" && tab.stale ? h("span", { class: "stale", title: "Changed or removed on disk" }, "!") : null,
      h("button", {
        class: "tab-close", "aria-label": `Close ${name}`, html: glyph.close,
        onclick: (e: Event) => { e.stopPropagation(); closeTab(tab); },
      }),
    );
    return el;
  }));
  bar.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
