// Package gitx reads repository state by calling the git command.
package gitx

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"ideator/internal/workspace"
)

type Change struct {
	Path    string `json:"path"`    // relative to the repository top level
	OldPath string `json:"oldPath"` // set for renames
	Code    string `json:"code"`    // M, A, D, R, U (untracked) or C (conflict)
	Staged  bool   `json:"staged"`
}

type Status struct {
	Repo    bool     `json:"repo"`
	Branch  string   `json:"branch"`
	Top     string   `json:"top"`
	Changes []Change `json:"changes"`
}

type Diff struct {
	Before string `json:"before"`
	After  string `json:"after"`
	Note   string `json:"note"` // set when no text diff can be shown
}

func run(dir string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	// core.fsmonitor can name a program to run; never let an opened repo do that.
	base := []string{"-c", "core.fsmonitor=false", "-c", "core.quotepath=false"}
	cmd := exec.CommandContext(ctx, "git", append(base, args...)...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GIT_OPTIONAL_LOCKS=0", "GIT_TERMINAL_PROMPT=0")
	hideWindow(cmd)
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	if err := cmd.Run(); err != nil {
		if msg := strings.TrimSpace(errb.String()); msg != "" {
			return nil, errors.New(msg)
		}
		return nil, err
	}
	return out.Bytes(), nil
}

func top(dir string) (string, error) {
	out, err := run(dir, "rev-parse", "--show-toplevel")
	if err != nil {
		return "", err
	}
	return filepath.FromSlash(strings.TrimRight(string(out), "\r\n")), nil
}

// Files lists tracked and untracked files under dir, honouring .gitignore.
func Files(dir string) ([]string, error) {
	out, err := run(dir, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate")
	if err != nil {
		return nil, err
	}
	var files []string
	for _, f := range strings.Split(string(out), "\x00") {
		if f != "" {
			files = append(files, f)
		}
	}
	return files, nil
}

func GetStatus(dir string) Status {
	s := Status{Changes: []Change{}}
	t, err := top(dir)
	if err != nil {
		return s
	}
	s.Repo, s.Top = true, t
	if b, err := run(t, "symbolic-ref", "--short", "-q", "HEAD"); err == nil {
		s.Branch = strings.TrimSpace(string(b))
	} else if b, err := run(t, "rev-parse", "--short", "HEAD"); err == nil {
		s.Branch = strings.TrimSpace(string(b))
	}
	out, err := run(t, "status", "--porcelain=v1", "-z", "--untracked-files=all")
	if err != nil {
		return s
	}
	s.Changes = parseStatus(string(out))
	return s
}

func parseStatus(out string) []Change {
	changes := []Change{}
	fields := strings.Split(out, "\x00")
	for i := 0; i < len(fields); i++ {
		f := fields[i]
		if len(f) < 4 {
			continue
		}
		x, y, path, old := f[0], f[1], f[3:], ""
		if x == 'R' || x == 'C' || y == 'R' || y == 'C' {
			if i+1 < len(fields) {
				i++
				old = fields[i]
			}
		}
		switch {
		case x == '?':
			changes = append(changes, Change{Path: path, Code: "U"})
		case x == 'U' || y == 'U' || (x == 'A' && y == 'A') || (x == 'D' && y == 'D'):
			changes = append(changes, Change{Path: path, Code: "C"})
		default:
			if x != ' ' {
				changes = append(changes, Change{Path: path, OldPath: old, Code: string(x), Staged: true})
			}
			if y != ' ' {
				changes = append(changes, Change{Path: path, Code: string(y)})
			}
		}
	}
	return changes
}

// GetDiff returns both sides of one change so the editor can compare them.
func GetDiff(dir string, c Change) (Diff, error) {
	t, err := top(dir)
	if err != nil {
		return Diff{}, err
	}
	abs, err := workspace.Resolve(t, c.Path)
	if err != nil {
		return Diff{}, err
	}
	old := c.OldPath
	if old == "" {
		old = c.Path
	}
	// A missing blob (new file, first commit) is simply an empty side.
	blob := func(spec string) []byte {
		out, err := run(t, "cat-file", "blob", spec)
		if err != nil {
			return nil
		}
		return out
	}
	work := func() ([]byte, error) {
		st, err := os.Lstat(abs)
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		if st.Mode()&os.ModeSymlink != 0 {
			target, err := os.Readlink(abs)
			return []byte(target), err
		}
		data, _, err := workspace.ReadLimited(abs)
		return data, err
	}

	var before, after []byte
	switch {
	case c.Staged:
		before, after = blob("HEAD:"+old), blob(":0:"+c.Path)
	case c.Code == "C":
		before = blob("HEAD:" + c.Path)
		after, err = work()
	case c.Code == "U":
		after, err = work()
	default:
		before = blob(":0:" + c.Path)
		after, err = work()
	}
	if err != nil {
		return Diff{Note: err.Error()}, nil
	}
	if !workspace.IsText(before) || !workspace.IsText(after) {
		return Diff{Note: "Binary file. There is no text diff to show."}, nil
	}
	if len(before) > workspace.MaxFileSize || len(after) > workspace.MaxFileSize {
		return Diff{Note: "File is too large to compare."}, nil
	}
	lf := func(b []byte) string { return strings.ReplaceAll(string(b), "\r\n", "\n") }
	return Diff{Before: lf(before), After: lf(after)}, nil
}
