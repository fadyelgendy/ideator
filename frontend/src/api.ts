// Typed wrappers around the Go methods in app.go.
import { Call, Events } from "@wailsio/runtime";

export interface State { folder: string; name: string; theme: "dark" | "light"; fontSize: number }
export interface Entry { name: string; path: string; dir: boolean }
export interface FileData { path: string; content: string; crlf: boolean; modTime: string }
export interface Match { path: string; line: number; col: number; len: number; text: string }
export interface Change { path: string; oldPath: string; code: string; staged: boolean }
export interface GitStatus { repo: boolean; branch: string; top: string; changes: Change[] }
export interface Diff { before: string; after: string; note: string }

const call = <T>(method: string, ...args: unknown[]) =>
  Call.ByName(`main.App.${method}`, ...args) as unknown as Promise<T>;

export const api = {
  getState: () => call<State>("GetState"),
  setPreferences: (theme: string, size: number) => call<void>("SetPreferences", theme, size),
  pickFolder: () => call<string>("PickFolder"),
  openFolder: (path: string) => call<State>("OpenFolder", path),
  listDir: (path: string) => call<Entry[]>("ListDir", path),
  readFile: (path: string) => call<FileData>("ReadFile", path),
  saveFile: (f: FileData, force: boolean) =>
    call<{ modTime: string; conflict: boolean }>("SaveFile", f, force),
  create: (path: string, dir: boolean) => call<void>("CreateEntry", path, dir),
  rename: (from: string, to: string) => call<void>("RenameEntry", from, to),
  remove: (path: string) => call<void>("DeleteEntry", path),
  allFiles: () => call<string[]>("AllFiles"),
  search: (q: string) => call<Match[]>("Search", q),
  gitStatus: () => call<GitStatus>("GitStatus"),
  gitDiff: (c: Change) => call<Diff>("GitDiff", c),
  startTerminal: (id: string, cols: number, rows: number) => call<void>("StartTerminal", id, cols, rows),
  writeTerminal: (id: string, data: string) => call<void>("WriteTerminal", id, data),
  resizeTerminal: (id: string, cols: number, rows: number) => call<void>("ResizeTerminal", id, cols, rows),
  closeTerminal: (id: string) => call<void>("CloseTerminal", id),
  watch: (dirs: string[]) => call<void>("Watch", dirs),
  setDirty: (n: number) => call<void>("SetDirty", n),
};

export const on = <T>(name: string, fn: (data: T) => void) =>
  Events.On(name, (e: { data: unknown }) => fn(e.data as T));
