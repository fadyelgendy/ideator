//go:build !windows

package term

import (
	"strings"
	"sync"
	"testing"
	"time"
)

func TestShellRunsAndExits(t *testing.T) {
	t.Setenv("SHELL", "/bin/sh")
	var mu sync.Mutex
	var out strings.Builder
	exit := make(chan struct{})
	m := NewManager(
		func(_ string, b []byte) { mu.Lock(); out.Write(b); mu.Unlock() },
		func(string) { close(exit) },
	)
	if err := m.Start("1", t.TempDir(), 80, 24); err != nil {
		t.Fatal(err)
	}
	if err := m.Write("1", "echo ideator-$((40+2)); exit\n"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-exit:
	case <-time.After(10 * time.Second):
		t.Fatal("shell did not exit")
	}
	mu.Lock()
	defer mu.Unlock()
	if !strings.Contains(out.String(), "ideator-42") {
		t.Fatalf("output: %q", out.String())
	}
}
