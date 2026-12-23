//go:build windows

package gitx

import (
	"os/exec"
	"syscall"
)

// hideWindow stops a console window flashing up for every git call.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}
