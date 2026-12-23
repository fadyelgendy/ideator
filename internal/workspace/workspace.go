// Package workspace handles every file operation inside the opened folder.
package workspace

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"unicode/utf8"
)

// MaxFileSize is the largest file the editor will open.
const MaxFileSize = 5 << 20

var ErrConflict = errors.New("file changed on disk")

// skipDirs are never indexed or searched outside a git repository.
var skipDirs = map[string]bool{
	".git": true, "node_modules": true, "vendor": true, "__pycache__": true,
	".venv": true, "venv": true, "dist": true, "build": true, "target": true,
}

type Entry struct {
	Name string `json:"name"`
	Path string `json:"path"` // relative to the root, always with "/"
	Dir  bool   `json:"dir"`
}

type File struct {
	Path    string `json:"path"`
	Content string `json:"content"` // always "\n" line endings
	CRLF    bool   `json:"crlf"`
	ModTime string `json:"modTime"` // nanoseconds; a string so JS keeps precision
}

// Resolve turns a relative path into an absolute one and refuses to leave root.
func Resolve(root, rel string) (string, error) {
	if root == "" {
		return "", errors.New("no folder is open")
	}
	abs := filepath.Join(root, filepath.FromSlash(rel))
	r, err := filepath.Rel(root, abs)
	if err != nil || r == ".." || strings.HasPrefix(r, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("%q is outside the open folder", rel)
	}
	return abs, nil
}

func List(root, rel string) ([]Entry, error) {
	dir, err := Resolve(root, rel)
	if err != nil {
		return nil, err
	}
	items, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	out := make([]Entry, 0, len(items))
	for _, it := range items {
		name := it.Name()
		if name == ".git" || name == ".DS_Store" {
			continue
		}
		isDir := it.IsDir()
		if it.Type()&fs.ModeSymlink != 0 {
			if st, err := os.Stat(filepath.Join(dir, name)); err == nil {
				isDir = st.IsDir()
			}
		}
		out = append(out, Entry{Name: name, Path: join(rel, name), Dir: isDir})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Dir != out[j].Dir {
			return out[i].Dir
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out, nil
}

func join(dir, name string) string {
	if dir == "" {
		return name
	}
	return dir + "/" + name
}

// IsText reports whether data looks like UTF-8 text.
func IsText(data []byte) bool {
	return bytes.IndexByte(data, 0) < 0 && utf8.Valid(data)
}

// ReadLimited reads a file, refusing anything that is not an editable text file.
func ReadLimited(abs string) ([]byte, os.FileInfo, error) {
	st, err := os.Stat(abs)
	if err != nil {
		return nil, nil, err
	}
	if !st.Mode().IsRegular() {
		return nil, nil, errors.New("not a regular file")
	}
	if st.Size() > MaxFileSize {
		return nil, nil, fmt.Errorf("file is larger than %d MB", MaxFileSize>>20)
	}
	f, err := os.Open(abs)
	if err != nil {
		return nil, nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, MaxFileSize))
	if err != nil {
		return nil, nil, err
	}
	if !IsText(data) {
		return nil, nil, errors.New("binary or non UTF-8 file")
	}
	return data, st, nil
}

func modTime(st os.FileInfo) string { return fmt.Sprint(st.ModTime().UnixNano()) }

func Read(root, rel string) (File, error) {
	abs, err := Resolve(root, rel)
	if err != nil {
		return File{}, err
	}
	data, st, err := ReadLimited(abs)
	if err != nil {
		return File{}, err
	}
	s := string(data)
	crlf := strings.Contains(s, "\r\n")
	if crlf {
		s = strings.ReplaceAll(s, "\r\n", "\n")
	}
	return File{Path: rel, Content: s, CRLF: crlf, ModTime: modTime(st)}, nil
}

// Write saves f. If f.ModTime is set and the file on disk is newer, it returns
// ErrConflict unless force is true. The new modification time is returned.
func Write(root string, f File, force bool) (string, error) {
	abs, err := Resolve(root, f.Path)
	if err != nil {
		return "", err
	}
	// Write through symlinks instead of replacing the link with a file.
	if target, err := filepath.EvalSymlinks(abs); err == nil {
		abs = target
	}
	mode := os.FileMode(0o644)
	if st, err := os.Stat(abs); err == nil {
		mode = st.Mode().Perm()
		if !force && f.ModTime != "" && modTime(st) != f.ModTime {
			return "", ErrConflict
		}
	}
	content := f.Content
	if f.CRLF {
		content = strings.ReplaceAll(content, "\n", "\r\n")
	}
	// Write to a temp file and rename, so a crash never leaves a half file.
	tmp, err := os.CreateTemp(filepath.Dir(abs), ".ideator-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.WriteString(content)
	if err == nil {
		err = tmp.Chmod(mode)
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return "", err
	}
	if err := os.Rename(tmp.Name(), abs); err != nil {
		return "", err
	}
	st, err := os.Stat(abs)
	if err != nil {
		return "", err
	}
	return modTime(st), nil
}

// Create makes a new empty file or folder. It never overwrites.
func Create(root, rel string, dir bool) error {
	abs, err := Resolve(root, rel)
	if err != nil {
		return err
	}
	if dir {
		if _, err := os.Lstat(abs); err == nil {
			return fmt.Errorf("%q already exists", rel)
		}
		return os.MkdirAll(abs, 0o755)
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return err
	}
	f, err := os.OpenFile(abs, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	return f.Close()
}

func Rename(root, from, to string) error {
	a, err := Resolve(root, from)
	if err != nil {
		return err
	}
	b, err := Resolve(root, to)
	if err != nil {
		return err
	}
	if a == filepath.Clean(root) {
		return errors.New("cannot rename the open folder")
	}
	if dst, err := os.Lstat(b); err == nil {
		// Allow case-only renames on case-insensitive disks.
		src, err := os.Lstat(a)
		if err != nil || !os.SameFile(src, dst) {
			return fmt.Errorf("%q already exists", to)
		}
	}
	return os.Rename(a, b)
}

func Delete(root, rel string) error {
	abs, err := Resolve(root, rel)
	if err != nil {
		return err
	}
	if abs == filepath.Clean(root) {
		return errors.New("cannot delete the open folder")
	}
	return os.RemoveAll(abs)
}
