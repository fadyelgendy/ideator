# Ideator

A small, fast desktop code editor built with Go and [Wails v3](https://wails.io).

## Features

- Syntax highlighting for Python, Go and JavaScript (also TypeScript, JSON, HTML, CSS, Markdown, YAML)
- Built-in terminal with multiple tabs
- Git diff viewer: staged, unstaged and new files, side by side or inline
- File icons (Material Icon Theme)
- Go to file, command palette, search across files
- Tabs, find and replace, multiple cursors, code folding, light and dark themes
- Notices files changed by other programs and will not silently overwrite them

## Download

Ready-made builds are on the [Releases page](https://github.com/fadyelgendy/ideator/releases/latest):

| System | File |
|--------|------|
| macOS (Apple Silicon) | `ideator-macos-arm64.zip` |
| Windows | `ideator-windows-amd64.zip` |
| Linux | `ideator-linux-x86_64.tar.gz`, `ideator-linux-aarch64.tar.gz` |

The builds carry no developer certificate. On macOS, when the first open is refused, allow it under
System Settings, Privacy & Security, or run `xattr -d com.apple.quarantine /Applications/Ideator.app`.
On Windows, choose More info, then Run anyway.

## Build

You need Go 1.26+, Node 22.12+, git, and:

| System  | Also needed |
|---------|-------------|
| macOS   | Xcode command line tools (`xcode-select --install`) |
| Windows | WebView2 runtime (already on Windows 11 and most Windows 10) |
| Linux   | `sudo apt install build-essential pkg-config libgtk-4-dev libwebkitgtk-6.0-dev` (Ubuntu 24.04 names; Wails needs GTK 4.14 or newer) |

The first build downloads dependencies and creates `go.sum`.

```sh
make run DIR=~/code/myproject   # macOS / Linux
make app                        # macOS: bin/Ideator.app
powershell -ExecutionPolicy Bypass -File build.ps1   # Windows: bin\ideator.exe
```

After that, `ideator path/to/folder` opens a folder. Ideator remembers the last one.

`make release` builds all three desktops into `bin/`: the zipped macOS app, the zipped
`ideator.exe` (cross-compiled from macOS or Linux) and a Linux tarball that carries the
menu entry and icons. Off Linux the Linux build runs in Docker (`LINUX_PLATFORM=linux/arm64`
for an ARM machine). There, unpack the tarball and copy `bin/` and `share/` to `/usr/local`
or `~/.local`, or run `sudo make install`, so menus and the dock find the icon.

## Release

Pushing a tag such as `v0.1.0` makes [GitHub Actions](.github/workflows/release.yml) build the same
archives and publish them as a GitHub Release. The tag's message becomes the release notes.

```sh
git tag -a v0.1.1 -m "What changed"
git push origin v0.1.1
```

To publish without Actions, build locally and upload the archives with `gh`:

```sh
make release                            # macOS, Windows, Linux x86_64
make linux LINUX_PLATFORM=linux/arm64   # Linux arm64, off Linux
gh release create v0.1.1 bin/ideator-* --notes-from-tag
```

The version the app reports comes from `build/Info.plist` and `build/windows/info.json`. Run `make icons`
after changing the latter, because it is compiled into the Windows exe.

## Shortcuts (use Cmd instead of Ctrl on macOS)

| Keys | Action |
|------|--------|
| Ctrl+P / Ctrl+Shift+P | Go to file / all commands |
| Ctrl+O, Ctrl+N, Ctrl+S, Ctrl+W | Open folder, new file, save, close tab |
| Ctrl+F / Ctrl+Shift+F | Find in file / search all files |
| Ctrl+D, Ctrl+/ | Select next match, toggle comment |
| Ctrl+Shift+G / Ctrl+Shift+E | Source control / files |
| Ctrl+B | Toggle sidebar |
| Ctrl+` / Ctrl+Shift+` | Terminal (Ctrl on macOS too) / new terminal |
| Ctrl+Tab | Next tab |
| Ctrl + = - 0 | Font size |

Right-click the file tree to create, rename or delete.
On Windows and Linux, plain Ctrl keys go to the shell while the terminal has focus.

## Layout

```
main.go, app.go        window, and the methods the interface calls
internal/workspace     files and search
internal/gitx          git status and diffs
internal/term          shells (PTY / ConPTY)
frontend/src           TypeScript interface (CodeMirror 6, xterm.js)
build/                 icons for every platform, Windows manifest and version info, Linux desktop entry
frontend/scripts       appicon.mjs draws the app icon (`make icons`); icons.mjs copies the file icons
```

## Not included yet

Autocomplete from a language server (go to definition, errors as you type),
staging and committing from the interface (use the terminal), a debugger,
and extensions.
