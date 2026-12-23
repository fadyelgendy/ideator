// Package term runs shells attached to pseudo terminals.
package term

import (
	"errors"
	"os"
	"os/exec"
	"runtime"
	"sync"
	"time"

	"github.com/aymanbagabas/go-pty"
)

type session struct {
	pty  pty.Pty
	cmd  *pty.Cmd
	once sync.Once
}

func (s *session) close() {
	s.once.Do(func() { s.pty.Close() })
}

// Manager owns all open terminals.
type Manager struct {
	mu       sync.Mutex
	sessions map[string]*session
	OnData   func(id string, data []byte)
	OnExit   func(id string)
}

func NewManager(onData func(string, []byte), onExit func(string)) *Manager {
	return &Manager{sessions: map[string]*session{}, OnData: onData, OnExit: onExit}
}

func shell() (string, []string) {
	if runtime.GOOS == "windows" {
		for _, name := range []string{"pwsh.exe", "powershell.exe"} {
			if p, err := exec.LookPath(name); err == nil {
				return p, []string{"-NoLogo"}
			}
		}
		return os.Getenv("COMSPEC"), nil
	}
	sh := os.Getenv("SHELL")
	if sh == "" {
		sh = "/bin/bash"
		if runtime.GOOS == "darwin" {
			sh = "/bin/zsh"
		}
	}
	// A login shell, so apps started from the Dock still get the user's PATH.
	return sh, []string{"-l"}
}

func (m *Manager) Start(id, dir string, cols, rows int) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.sessions[id]; ok {
		return errors.New("terminal already exists")
	}
	p, err := pty.New()
	if err != nil {
		return err
	}
	if cols > 0 && rows > 0 {
		_ = p.Resize(cols, rows)
	}
	name, args := shell()
	cmd := p.Command(name, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "TERM=xterm-256color", "COLORTERM=truecolor", "TERM_PROGRAM=ideator")
	if err := cmd.Start(); err != nil {
		p.Close()
		return err
	}
	s := &session{pty: p, cmd: cmd}
	m.sessions[id] = s

	done := make(chan struct{})
	go func() {
		defer close(done)
		buf := make([]byte, 32<<10)
		for {
			n, err := p.Read(buf)
			if n > 0 {
				m.OnData(id, append([]byte(nil), buf[:n]...))
			}
			if err != nil {
				return
			}
		}
	}()
	go func() {
		_ = cmd.Wait()
		// Give the reader a moment to drain the last output, then close.
		select {
		case <-done:
		case <-time.After(150 * time.Millisecond):
		}
		s.close()
		m.mu.Lock()
		current := m.sessions[id] == s
		if current {
			delete(m.sessions, id)
		}
		m.mu.Unlock()
		if current {
			m.OnExit(id)
		}
	}()
	return nil
}

func (m *Manager) get(id string) *session {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.sessions[id]
}

func (m *Manager) Write(id, data string) error {
	s := m.get(id)
	if s == nil {
		return errors.New("terminal is closed")
	}
	_, err := s.pty.Write([]byte(data))
	return err
}

func (m *Manager) Resize(id string, cols, rows int) {
	if s := m.get(id); s != nil && cols > 0 && rows > 0 {
		_ = s.pty.Resize(cols, rows)
	}
}

func (m *Manager) Close(id string) {
	m.mu.Lock()
	s := m.sessions[id]
	delete(m.sessions, id)
	m.mu.Unlock()
	if s == nil {
		return
	}
	if s.cmd.Process != nil {
		_ = s.cmd.Process.Kill()
	}
	s.close()
}

func (m *Manager) CloseAll() {
	m.mu.Lock()
	ids := make([]string, 0, len(m.sessions))
	for id := range m.sessions {
		ids = append(ids, id)
	}
	m.mu.Unlock()
	for _, id := range ids {
		m.Close(id)
	}
}
