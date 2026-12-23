// Terminal panel: one xterm.js instance per shell running in Go.
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal } from "@xterm/xterm";
import { Browser } from "@wailsio/runtime";
import { api, on } from "./api";
import { $, errorText, glyph, h, toast } from "./ui";

interface Shell { id: string; n: number; term: Terminal; fit: FitAddon; host: HTMLElement; queue: string; sending: boolean }

const shells: Shell[] = [];
let current: Shell | null = null;
let counter = 0;
let fontSize = 14;
const listeners: (() => void)[] = [];
export const onTerminalToggle = (fn: () => void) => listeners.push(fn);

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
function colors() {
  const v = (n: string) => css(`--${n}`);
  return {
    background: v("panel"), foreground: v("text"), cursor: v("accent"), cursorAccent: v("panel"),
    selectionBackground: v("selection"),
    black: v("ansi-black"), red: v("red"), green: v("green"), yellow: v("yellow"),
    blue: v("blue"), magenta: v("magenta"), cyan: v("cyan"), white: v("ansi-white"),
    brightBlack: v("muted"), brightRed: v("red"), brightGreen: v("green"), brightYellow: v("yellow"),
    brightBlue: v("blue"), brightMagenta: v("magenta"), brightCyan: v("cyan"), brightWhite: v("text"),
  };
}

export const terminalVisible = () => !$("#terminal").hidden;

// Calls into Go can overtake each other, so send input strictly one at a time.
async function flush(s: Shell) {
  if (s.sending) return;
  s.sending = true;
  while (s.queue) {
    const data = s.queue;
    s.queue = "";
    try { await api.writeTerminal(s.id, data); } catch { break; }
  }
  s.sending = false;
}

export async function newTerminal() {
  setVisible(true);
  const host = h("div", { class: "term-host" });
  $("#term-hosts").append(host);
  const term = new Terminal({
    fontFamily: css("--mono"), fontSize: fontSize - 1, theme: colors(), cursorBlink: true,
    scrollback: 5000, allowProposedApi: false,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon((_, url) => { Browser.OpenURL(url); }));
  const s: Shell = { id: crypto.randomUUID(), n: ++counter, term, fit, host, queue: "", sending: false };
  shells.push(s);
  term.open(host);
  select(s);
  // Register input before starting, and the session before output can arrive.
  term.onData((d) => { s.queue += d; flush(s); });
  term.onResize(({ cols, rows }) => api.resizeTerminal(s.id, cols, rows));
  try { await api.startTerminal(s.id, term.cols, term.rows); }
  catch (e) { toast(`Could not start a terminal: ${errorText(e)}`); drop(s); }
}

function select(s: Shell) {
  current = s;
  for (const o of shells) o.host.hidden = o !== s;
  renderBar();
  fitTerminal();
  s.term.focus();
}

function drop(s: Shell) {
  const i = shells.indexOf(s);
  if (i < 0) return;
  shells.splice(i, 1);
  s.term.dispose();
  s.host.remove();
  if (current === s) {
    current = null;
    const next = shells[Math.min(i, shells.length - 1)];
    if (next) select(next);
    else setVisible(false);
  } else renderBar();
}

function kill(s: Shell) {
  api.closeTerminal(s.id);
  drop(s);
}

export function closeAllTerminals() {
  for (const s of [...shells]) kill(s);
  counter = 0;
}

function renderBar() {
  $("#term-bar").replaceChildren(
    ...shells.map((s) => h("div", { class: `term-tab${s === current ? " active" : ""}` },
      h("button", { onclick: () => select(s) }, `Terminal ${s.n}`),
      h("button", { class: "tab-close", "aria-label": `Close terminal ${s.n}`, html: glyph.close, onclick: () => kill(s) }))),
    h("button", { class: "icon-btn", title: "New terminal", "aria-label": "New terminal", html: glyph.plus, onclick: () => newTerminal() }),
    h("span", { class: "grow" }),
    h("button", { class: "icon-btn", title: "Hide panel", "aria-label": "Hide terminal panel", html: glyph.close, onclick: () => setVisible(false) }),
  );
}

export function setVisible(visible: boolean) {
  $("#terminal").hidden = !visible;
  $("#split-term").hidden = !visible;
  listeners.forEach((fn) => fn());
  if (visible) fitTerminal();
}

export function toggleTerminal() {
  if (!terminalVisible()) {
    setVisible(true);
    if (current) current.term.focus();
    else newTerminal();
  } else if (current && !current.host.contains(document.activeElement)) current.term.focus();
  else setVisible(false);
}

export function fitTerminal() {
  if (current && terminalVisible() && current.host.clientHeight > 0) current.fit.fit();
}

export function styleTerminals(size: number) {
  fontSize = size;
  for (const s of shells) {
    s.term.options.theme = colors();
    s.term.options.fontSize = size - 1;
  }
  fitTerminal();
}

export function initTerminal() {
  on<[string, string]>("term:data", ([id, b64]) => {
    shells.find((s) => s.id === id)?.term.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  });
  on<string>("term:exit", (id) => {
    const s = shells.find((x) => x.id === id);
    if (s) drop(s);
  });
  new ResizeObserver(() => fitTerminal()).observe($("#term-hosts"));
}
