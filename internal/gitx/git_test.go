package gitx

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestStatusAndDiff(t *testing.T) {
	dir := t.TempDir()
	git := func(args ...string) {
		cmd := exec.Command("git", append([]string{"-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"}, args...)...)
		cmd.Dir = dir
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %s", args, out)
		}
	}
	write := func(name, s string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(s), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	git("init", "-q", "-b", "main")
	write("a file.txt", "one\n")
	write("old.txt", "same content\n")
	git("add", ".")
	git("commit", "-qm", "init")
	write("a file.txt", "two\n")
	git("add", "a file.txt")
	write("a file.txt", "three\n")
	git("mv", "old.txt", "new.txt")
	write("fresh.py", "print(1)\n")

	s := GetStatus(dir)
	if !s.Repo || s.Branch != "main" || len(s.Changes) != 4 {
		t.Fatalf("status: %+v", s)
	}
	for _, c := range s.Changes {
		d, err := GetDiff(dir, c)
		if err != nil || d.Note != "" {
			t.Fatalf("%+v: %v %s", c, err, d.Note)
		}
		var want Diff
		switch {
		case c.Path == "a file.txt" && c.Staged:
			want = Diff{Before: "one\n", After: "two\n"}
		case c.Path == "a file.txt":
			want = Diff{Before: "two\n", After: "three\n"}
		case c.Path == "new.txt":
			want = Diff{Before: "same content\n", After: "same content\n"}
		default:
			want = Diff{After: "print(1)\n"}
		}
		if d != want {
			t.Fatalf("%+v: got %+v want %+v", c, d, want)
		}
	}
}

func TestNotARepo(t *testing.T) {
	if GetStatus(t.TempDir()).Repo {
		t.Fatal("expected Repo=false")
	}
}
