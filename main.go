// Ideator is a small, fast desktop code editor.
package main

import (
	"embed"
	"io/fs"
	"log"
	"log/slog"
	"os"
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var icon []byte

func main() {
	folder := ""
	if len(os.Args) > 1 {
		folder = os.Args[1] // ideator path/to/project
	}
	service := NewApp(folder)

	dist, err := fs.Sub(assets, "frontend/dist")
	if err != nil {
		log.Fatal(err)
	}

	// Set once the user agrees to throw away unsaved work.
	discard := false
	var app *application.App
	confirmQuit := func() {
		d := app.Dialog.Question().
			SetTitle("Unsaved changes").
			SetMessage("Some files have unsaved changes. Quit and lose them?")
		d.AddButton("Quit").OnClick(func() { discard = true; app.Quit() })
		keep := d.AddButton("Keep editing")
		d.SetDefaultButton(keep)
		d.SetCancelButton(keep)
		d.Show()
	}

	app = application.New(application.Options{
		Name:        "Ideator",
		Description: "A small, fast code editor",
		Icon:        icon,
		LogLevel:    slog.LevelWarn,
		Services:    []application.Service{application.NewService(service)},
		Assets: application.AssetOptions{
			Handler:        application.AssetFileServerFS(dist),
			DisableLogging: true,
		},
		ShouldQuit: func() bool {
			if discard || service.unsaved() == 0 {
				return true
			}
			confirmQuit()
			return false
		},
		OnShutdown: service.shutdown,
		Mac:        application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
	})

	if runtime.GOOS == "darwin" {
		// macOS needs an Edit menu for copy and paste to work.
		menu := app.NewMenu()
		menu.AddRole(application.AppMenu)
		menu.AddRole(application.EditMenu)
		app.Menu.Set(menu)
	}

	window := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            service.title(),
		Width:            1360,
		Height:           860,
		MinWidth:         720,
		MinHeight:        480,
		BackgroundColour: application.NewRGB(28, 34, 48),
		URL:              "/",
	})
	service.setTitle = func(t string) { window.SetTitle(t) }
	window.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
		if !discard && service.unsaved() > 0 {
			e.Cancel()
			confirmQuit()
		}
	})

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
