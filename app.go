package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/wailsapp/wails/v3/pkg/application"

	"ideator/internal/gitx"
	"ideator/internal/term"
	"ideator/internal/workspace"
)

const termChunk = 4096

type Settings struct {
	Folder   string `json:"folder"`
	Theme    string `json:"theme"`
	FontSize int    `json:"fontSize"`
}

// App is the service the interface talks to. Every exported method is callable
// from JavaScript.
type App struct {
	mu       sync.Mutex
	root     string
	settings Settings
	terms    *term.Manager
	watcher  *fsnotify.Watcher
	watched  map[string]bool
	cancel   context.CancelFunc // cancels the running search
	dirty    int
	// setTitle renames the native window; main sets it.
	setTitle func(string)
}

func (a *App) title() string {
	if root := a.dir(); root != "" {
		return filepath.Base(root) + " - Ideator"
	}
	return "Ideator"
}

func emit(name string, data ...any) {
	if a := application.Get(); a != nil {
		a.Event.Emit(name, data...)
	}
}

func NewApp(folder string) *App {
	a := &App{watched: map[string]bool{}, settings: Settings{Theme: "dark", FontSize: 14}}
	if data, err := os.ReadFile(settingsPath()); err == nil {
		_ = json.Unmarshal(data, &a.settings)
	}
	if folder == "" {
		folder = a.settings.Folder
	}
	if st, err := os.Stat(folder); folder != "" && err == nil && st.IsDir() {
		a.root, _ = filepath.Abs(folder)
	}
	a.terms = term.NewManager(
		func(id string, b []byte) {
			// Wails sends events over 8 KB by a separate fetch, which could
			// arrive out of order. Small chunks keep terminal output in order.
			for len(b) > 0 {
				n := min(len(b), termChunk)
				emit("term:data", []string{id, base64.StdEncoding.EncodeToString(b[:n])})
				b = b[n:]
			}
		},
		func(id string) { emit("term:exit", id) },
	)
	a.startWatcher()
	return a
}

func settingsPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	return filepath.Join(dir, "ideator", "settings.json")
}

func (a *App) saveSettings() {
	data, _ := json.MarshalIndent(a.settings, "", "  ")
	p := settingsPath()
	if os.MkdirAll(filepath.Dir(p), 0o700) == nil {
		_ = os.WriteFile(p, data, 0o600)
	}
}

func (a *App) dir() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.root
}

// --- settings and folder ---

type State struct {
	Folder   string `json:"folder"`
	Name     string `json:"name"`
	Theme    string `json:"theme"`
	FontSize int    `json:"fontSize"`
}

func (a *App) GetState() State {
	a.mu.Lock()
	defer a.mu.Unlock()
	s := State{Folder: a.root, Theme: a.settings.Theme, FontSize: a.settings.FontSize}
	if a.root != "" {
		s.Name = filepath.Base(a.root)
	}
	return s
}

func (a *App) SetPreferences(theme string, fontSize int) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.settings.Theme = theme
	a.settings.FontSize = min(max(fontSize, 10), 28)
	a.saveSettings()
}

// PickFolder shows the native folder dialog. It returns "" if cancelled.
func (a *App) PickFolder() (string, error) {
	return application.Get().Dialog.OpenFile().
		CanChooseDirectories(true).
		CanChooseFiles(false).
		CanCreateDirectories(true).
		SetTitle("Open folder").
		PromptForSingleSelection()
}

func (a *App) OpenFolder(path string) (State, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return State{}, err
	}
	if st, err := os.Stat(abs); err != nil || !st.IsDir() {
		return State{}, errors.New("that folder does not exist")
	}
	a.terms.CloseAll()
	a.Watch(nil)
	a.mu.Lock()
	a.root = abs
	a.settings.Folder = abs
	a.saveSettings()
	a.mu.Unlock()
	if a.setTitle != nil {
		a.setTitle(a.title())
	}
	return a.GetState(), nil
}

// --- files ---

func (a *App) ListDir(rel string) ([]workspace.Entry, error) { return workspace.List(a.dir(), rel) }

func (a *App) ReadFile(rel string) (workspace.File, error) { return workspace.Read(a.dir(), rel) }

type SaveResult struct {
	ModTime  string `json:"modTime"`
	Conflict bool   `json:"conflict"`
}

func (a *App) SaveFile(f workspace.File, force bool) (SaveResult, error) {
	mt, err := workspace.Write(a.dir(), f, force)
	if errors.Is(err, workspace.ErrConflict) {
		return SaveResult{Conflict: true}, nil
	}
	return SaveResult{ModTime: mt}, err
}

func (a *App) CreateEntry(rel string, isDir bool) error {
	return workspace.Create(a.dir(), rel, isDir)
}

func (a *App) RenameEntry(from, to string) error { return workspace.Rename(a.dir(), from, to) }

func (a *App) DeleteEntry(rel string) error { return workspace.Delete(a.dir(), rel) }

// AllFiles feeds quick open and search.
func (a *App) AllFiles() []string {
	root := a.dir()
	if root == "" {
		return []string{}
	}
	if files, err := gitx.Files(root); err == nil {
		return append([]string{}, files...)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return append([]string{}, workspace.Walk(ctx, root)...)
}

func (a *App) Search(query string) []workspace.Match {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	a.mu.Lock()
	if a.cancel != nil {
		a.cancel()
	}
	a.cancel = cancel
	root := a.root
	a.mu.Unlock()
	defer cancel()
	if root == "" || query == "" {
		return []workspace.Match{}
	}
	return workspace.Search(ctx, root, a.AllFiles(), query)
}

// --- git ---

func (a *App) GitStatus() gitx.Status {
	if root := a.dir(); root != "" {
		return gitx.GetStatus(root)
	}
	return gitx.Status{Changes: []gitx.Change{}}
}

func (a *App) GitDiff(c gitx.Change) (gitx.Diff, error) { return gitx.GetDiff(a.dir(), c) }

// --- terminal ---

func (a *App) StartTerminal(id string, cols, rows int) error {
	dir := a.dir()
	if dir == "" {
		dir, _ = os.UserHomeDir()
	}
	return a.terms.Start(id, dir, cols, rows)
}

func (a *App) WriteTerminal(id, data string) error { return a.terms.Write(id, data) }

func (a *App) ResizeTerminal(id string, cols, rows int) { a.terms.Resize(id, cols, rows) }

func (a *App) CloseTerminal(id string) { a.terms.Close(id) }

// --- watching ---

func (a *App) startWatcher() {
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return // the interface also refreshes when the window gains focus
	}
	a.watcher = w
	go func() {
		var timer *time.Timer
		for {
			select {
			case _, ok := <-w.Events:
				if !ok {
					return
				}
				// Collapse bursts (a build, a checkout) into one refresh.
				if timer == nil {
					timer = time.AfterFunc(250*time.Millisecond, func() { emit("fs:changed") })
				} else {
					timer.Reset(250 * time.Millisecond)
				}
			case _, ok := <-w.Errors:
				if !ok {
					return
				}
			}
		}
	}()
}

// Watch replaces the set of watched folders: the ones visible in the tree and
// those holding open files. Watching the whole project would be too costly.
func (a *App) Watch(dirs []string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.watcher == nil {
		return
	}
	want := map[string]bool{}
	if a.root != "" && dirs != nil {
		for _, d := range append(dirs, "", ".git") {
			if abs, err := workspace.Resolve(a.root, d); err == nil {
				want[abs] = true
			}
		}
	}
	for p := range a.watched {
		if !want[p] {
			_ = a.watcher.Remove(p)
			delete(a.watched, p)
		}
	}
	for p := range want {
		if !a.watched[p] && a.watcher.Add(p) == nil {
			a.watched[p] = true
		}
	}
}

// --- lifecycle ---

// SetDirty tells the app how many files have unsaved changes.
func (a *App) SetDirty(n int) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.dirty = n
}

func (a *App) unsaved() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.dirty
}

func (a *App) shutdown() {
	a.terms.CloseAll()
	if a.watcher != nil {
		_ = a.watcher.Close()
	}
}
