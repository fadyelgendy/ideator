package workspace

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestResolveStaysInside(t *testing.T) {
	root := t.TempDir()
	if _, err := Resolve(root, "../x"); err == nil {
		t.Fatal("expected an error for a path outside the root")
	}
	if _, err := Resolve(root, "a/b.go"); err != nil {
		t.Fatal(err)
	}
	if err := Delete(root, ""); err == nil {
		t.Fatal("deleting the root must fail")
	}
}

func TestReadWriteKeepsLineEndingsAndDetectsConflicts(t *testing.T) {
	root := t.TempDir()
	p := filepath.Join(root, "a.py")
	if err := os.WriteFile(p, []byte("x = 1\r\ny = 2\r\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	f, err := Read(root, "a.py")
	if err != nil || !f.CRLF || f.Content != "x = 1\ny = 2\n" {
		t.Fatalf("read: %+v %v", f, err)
	}
	f.Content = "x = 3\n"
	mt, err := Write(root, f, false)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := os.ReadFile(p)
	if string(data) != "x = 3\r\n" {
		t.Fatalf("got %q", data)
	}
	if st, _ := os.Stat(p); st.Mode().Perm() != 0o755 {
		t.Fatalf("mode changed to %v", st.Mode())
	}
	f.ModTime = mt + "1" // pretend we loaded an older version
	if _, err := Write(root, f, false); !errors.Is(err, ErrConflict) {
		t.Fatalf("want conflict, got %v", err)
	}
	if _, err := Write(root, f, true); err != nil {
		t.Fatal(err)
	}
}

func TestSearch(t *testing.T) {
	root := t.TempDir()
	os.MkdirAll(filepath.Join(root, "node_modules"), 0o755)
	os.WriteFile(filepath.Join(root, "node_modules", "x.js"), []byte("needle"), 0o644)
	os.WriteFile(filepath.Join(root, "main.go"), []byte("a\n\t😀 Needle here\n"), 0o644)
	files := Walk(context.Background(), root)
	got := Search(context.Background(), root, files, "needle")
	if len(got) != 1 || got[0].Line != 2 || got[0].Col != 4 || got[0].Len != 6 {
		t.Fatalf("got %+v", got)
	}
}
