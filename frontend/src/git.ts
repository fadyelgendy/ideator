// Source control sidebar: what changed, and a click to see how.
import { api, type Change, type GitStatus } from "./api";
import { openDiff, setRepoPrefix } from "./editor";
import { iconFor } from "./icons";
import { $, glyph, h, report } from "./ui";

export let status: GitStatus = { repo: false, branch: "", top: "", changes: [] };
let version = 0;
const listeners: (() => void)[] = [];
export const onGitChange = (fn: () => void) => listeners.push(fn);

const names: Record<string, string> = {
  M: "Modified", A: "Added", D: "Deleted", R: "Renamed", C: "Conflict", U: "Untracked", T: "Type changed",
};

export async function refreshGit(folder: string) {
  const mine = ++version;
  try {
    const next = await api.gitStatus();
    if (mine !== version) return;
    status = next;
  } catch (e) { return report(e); }
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/$/, "");
  const top = norm(status.top), open = norm(folder);
  setRepoPrefix(open.toLowerCase().startsWith(top.toLowerCase() + "/") ? open.slice(top.length + 1) + "/" : "");
  render();
  listeners.forEach((fn) => fn());
}

function row(c: Change) {
  const slash = c.path.lastIndexOf("/");
  const name = c.path.slice(slash + 1);
  return h("button", {
    class: "change", title: `${names[c.code] ?? c.code}: ${c.path}`,
    onclick: () => openDiff(c),
  },
    iconFor(name),
    h("span", { class: `name code-${c.code}` }, name),
    h("span", { class: "dir" }, slash > 0 ? c.path.slice(0, slash) : ""),
    h("span", { class: `code code-${c.code}`, "aria-label": names[c.code] }, c.code),
  );
}

function render() {
  const staged = status.changes.filter((c) => c.staged);
  const work = status.changes.filter((c) => !c.staged);
  const group = (label: string, list: Change[]) =>
    list.length ? [h("h3", {}, label, h("span", { class: "count" }, String(list.length))), ...list.map(row)] : [];
  const body = h("div", { class: "changes" });
  if (!status.repo) body.append(h("p", { class: "empty" }, "This folder is not a git repository. Run git init in the terminal to start one."));
  else if (!status.changes.length) body.append(h("p", { class: "empty" }, "No changes. Your working tree is clean."));
  else body.append(...group("Staged", staged), ...group("Changes", work));
  $("#view-git").replaceChildren(
    h("header", { class: "side-head" }, h("h2", {}, "Source control"),
      h("button", { class: "icon-btn", title: "Refresh", "aria-label": "Refresh", html: glyph.refresh, onclick: () => window.dispatchEvent(new Event("ideator:refresh")) })),
    body,
  );
}
