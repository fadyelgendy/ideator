import { css } from "@codemirror/lang-css";
import { go } from "@codemirror/lang-go";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { yaml } from "@codemirror/lang-yaml";
import { indentUnit } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";

interface Language { name: string; ext: () => Extension; indent: string }

const lang = (name: string, ext: () => Extension, indent = "  "): Language => ({ name, ext, indent });
const js = lang("JavaScript", () => javascript({ jsx: true }));
const ts = lang("TypeScript", () => javascript({ typescript: true }));
const table: Record<string, Language> = {
  py: lang("Python", python, "    "), pyi: lang("Python", python, "    "), pyw: lang("Python", python, "    "),
  go: lang("Go", go, "\t"),
  js, mjs: js, cjs: js, jsx: js,
  ts, mts: ts, cts: ts,
  tsx: lang("TypeScript", () => javascript({ typescript: true, jsx: true })),
  json: lang("JSON", json), md: lang("Markdown", markdown),
  html: lang("HTML", html), htm: lang("HTML", html), css: lang("CSS", css),
  yml: lang("YAML", yaml), yaml: lang("YAML", yaml),
};
const plain = lang("Plain text", () => []);

export const languageFor = (path: string) =>
  table[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? plain;

/** Follow the file's own indentation, falling back to the language's custom. */
export function indentFor(path: string, content: string): { extension: Extension; label: string } {
  let unit = languageFor(path).indent;
  const lines = content.split("\n", 400);
  if (lines.some((l) => l.startsWith("\t"))) unit = "\t";
  else {
    const widths = lines.map((l) => /^( +)\S/.exec(l)?.[1].length ?? 0).filter((n) => n >= 2);
    if (widths.length) unit = " ".repeat(Math.min(8, Math.min(...widths)));
  }
  return {
    extension: [indentUnit.of(unit), EditorState.tabSize.of(4)],
    label: unit === "\t" ? "Tabs" : `Spaces: ${unit.length}`,
  };
}
