# macOS and Linux. On Windows use build.ps1.
APP     := ideator
LDFLAGS := -s -w
# Windows target: amd64 or arm64.
ARCH    ?= amd64
PREFIX  ?= /usr/local
UNAME   := $(shell uname)
# Linux off Linux: which Docker platform to build for, the image for it, and where
# its binary goes so that it does not replace the host's.
LINUX_PLATFORM ?= linux/amd64
LINUX_IMAGE := ideator-linux:$(lastword $(subst /, ,$(LINUX_PLATFORM)))
OUT     ?= bin/$(APP)

.PHONY: build binary run app windows linux linux-package macos-package windows-package install test icons release clean

frontend/node_modules: frontend/package.json
	cd frontend && npm install
	@touch $@

frontend/dist: frontend/node_modules $(shell find frontend/src frontend/index.html)
	cd frontend && npm run build
	@touch $@

# Compiles the Go binary against the frontend already in frontend/dist.
binary:
	go build -tags production -trimpath -ldflags "$(LDFLAGS)" -o $(OUT) .

build: frontend/dist
	go mod tidy
	$(MAKE) binary

run: build
	./bin/$(APP) $(DIR)

# macOS: make an Ideator.app you can drag into Applications.
app: build
	rm -rf bin/Ideator.app
	mkdir -p bin/Ideator.app/Contents/MacOS bin/Ideator.app/Contents/Resources
	cp bin/$(APP) bin/Ideator.app/Contents/MacOS/$(APP)
	cp build/Info.plist bin/Ideator.app/Contents/Info.plist
	cp build/darwin/icon.icns bin/Ideator.app/Contents/Resources/icon.icns
	codesign --force --sign - bin/Ideator.app

macos-package: app
	ditto -c -k --sequesterRsrc --keepParent bin/Ideator.app bin/ideator-macos-$(shell uname -m).zip

# Windows: cross-compiles from macOS or Linux.
windows: frontend/dist
	GOOS=windows GOARCH=$(ARCH) CGO_ENABLED=0 go build -tags production -trimpath -ldflags "$(LDFLAGS) -H windowsgui" -o bin/$(APP).exe .

windows-package: windows
	cd bin && rm -f ideator-windows-$(ARCH).zip && zip -q -X ideator-windows-$(ARCH).zip $(APP).exe

# Linux needs GTK 4 and WebKitGTK, so from macOS it builds inside Docker.
linux: frontend/dist
ifeq ($(UNAME),Linux)
	$(MAKE) binary linux-package
else
	docker build --platform $(LINUX_PLATFORM) -t $(LINUX_IMAGE) build/linux
	docker run --rm --platform $(LINUX_PLATFORM) --user "$(shell id -u):$(shell id -g)" -e HOME=/tmp \
	  -v "$(CURDIR)":/src -v "$(shell go env GOMODCACHE)":/go/pkg/mod:ro $(LINUX_IMAGE) make binary linux-package OUT=bin/linux/$(APP)
endif

# What a Linux desktop needs: the binary, a menu entry and icons.
linux-package: binary
	rm -rf bin/$(APP)-linux bin/$(APP)-linux-$(shell uname -m).tar.gz
	mkdir -p bin/$(APP)-linux/bin bin/$(APP)-linux/share/applications bin/$(APP)-linux/share/icons
	cp $(OUT) bin/$(APP)-linux/bin/$(APP)
	cp build/linux/ideator.desktop bin/$(APP)-linux/share/applications/
	cp -R build/linux/icons/hicolor bin/$(APP)-linux/share/icons/
	tar --owner=0 --group=0 --numeric-owner -czf bin/$(APP)-linux-$(shell uname -m).tar.gz -C bin/$(APP)-linux .
	rm -rf bin/$(APP)-linux

install: build
	install -Dm755 $(OUT) $(PREFIX)/bin/$(APP)
	install -Dm644 build/linux/ideator.desktop $(PREFIX)/share/applications/$(APP).desktop
	set -e; for s in 16 22 24 32 48 64 128 256 512; do \
	  install -Dm644 build/linux/icons/hicolor/$${s}x$$s/apps/$(APP).png $(PREFIX)/share/icons/hicolor/$${s}x$$s/apps/$(APP).png; \
	done
	-gtk-update-icon-cache -f -t $(PREFIX)/share/icons/hicolor

test: frontend/dist
	go mod tidy
	go test ./...

# Redraws the app icon for every platform from frontend/scripts/appicon.mjs.
icons: frontend/node_modules
	cd frontend && npm run appicon
	set -e; for a in amd64 arm64; do \
	  go run github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0 generate syso -arch $$a -icon build/windows/icon.ico \
	    -manifest build/windows/wails.exe.manifest -info build/windows/info.json -out $(APP)_windows_$$a.syso; \
	done

# Everything to publish for the three desktops, in bin/.
release: macos-package windows-package linux

clean:
	rm -rf bin frontend/dist frontend/node_modules
