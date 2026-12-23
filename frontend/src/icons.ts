import manifest from "./icons.json";
import { h } from "./ui";

const m = manifest as Record<"names" | "exts" | "folders" | "foldersOpen" | "defaults", Record<string, string>>;

export function iconFor(name: string, dir = false, open = false): HTMLImageElement {
  const n = name.toLowerCase();
  let file: string | undefined;
  if (dir) {
    file = (open ? m.foldersOpen[n] : m.folders[n]) ?? m.defaults[open ? "open" : "folder"];
  } else {
    file = m.names[n];
    // Longest extension first, so "x.test.js" beats "js".
    for (let i = n.indexOf("."); !file && i >= 0; i = n.indexOf(".", i + 1)) file = m.exts[n.slice(i + 1)];
    file ??= m.defaults.file;
  }
  return h("img", { class: "icon", src: `/icons/${file}`, alt: "", draggable: "false" });
}
