// Copies the Material Icon Theme (MIT) SVGs into public/ and writes a lookup table.
import { cpSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { basename, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const theme = require("material-icon-theme");
const pkg = join(import.meta.dirname, "..", "node_modules", "material-icon-theme");
const out = join(import.meta.dirname, "..", "public", "icons");

const m = theme.generateManifest();
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const file = (id) => m.iconDefinitions[id] && basename(m.iconDefinitions[id].iconPath);
const used = new Set();
function table(source) {
  const result = {};
  for (const [name, id] of Object.entries(source ?? {})) {
    const f = file(id);
    if (f && existsSync(join(pkg, "icons", f))) {
      result[name.toLowerCase()] = f;
      used.add(f);
    }
  }
  return result;
}

// VS Code maps these through language ids, so add the extensions explicitly.
const extra = {
  py: "python", pyi: "python", go: "go", js: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", jsx: "react", tsx: "react_ts", json: "json", html: "html", css: "css",
  md: "markdown", yml: "yaml", yaml: "yaml", sh: "console", toml: "toml", txt: "document",
  xml: "xml", sql: "database", ini: "settings", env: "tune",
};
const manifest = {
  names: table(m.fileNames),
  exts: table({ ...extra, ...m.fileExtensions }),
  folders: table(m.folderNames),
  foldersOpen: table(m.folderNamesExpanded),
  defaults: table({ file: m.file, folder: m.folder, open: m.folderExpanded }),
};
for (const f of used) cpSync(join(pkg, "icons", f), join(out, f));
cpSync(join(pkg, "LICENSE"), join(out, "LICENSE"));
writeFileSync(join(import.meta.dirname, "..", "src", "icons.json"), JSON.stringify(manifest));
console.log(`icons: ${used.size}`);
