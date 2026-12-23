# macOS and Linux. On Windows use build.ps1.
.PHONY: build run app test clean

frontend/node_modules: frontend/package.json
	cd frontend && npm install
	@touch $@

frontend/dist: frontend/node_modules $(shell find frontend/src frontend/index.html)
	cd frontend && npm run build
	@touch $@

build: frontend/dist
	go mod tidy
	go build -tags production -trimpath -ldflags "-s -w" -o bin/sable .

run: build
	./bin/sable $(DIR)

# macOS: make a Sable.app you can drag into Applications.
app: build
	rm -rf bin/Sable.app bin/icon.iconset
	mkdir -p bin/Sable.app/Contents/MacOS bin/Sable.app/Contents/Resources bin/icon.iconset
	cp bin/sable bin/Sable.app/Contents/MacOS/sable
	cp build/Info.plist bin/Sable.app/Contents/Info.plist
	for s in 16 32 128 256 512; do \
	  sips -z $$s $$s build/appicon.png --out bin/icon.iconset/icon_$${s}x$${s}.png >/dev/null; \
	  sips -z $$((s*2)) $$((s*2)) build/appicon.png --out bin/icon.iconset/icon_$${s}x$${s}@2x.png >/dev/null; \
	done
	iconutil -c icns bin/icon.iconset -o bin/Sable.app/Contents/Resources/icon.icns
	codesign --force --sign - bin/Sable.app

test: frontend/dist
	go mod tidy
	go test ./...

clean:
	rm -rf bin frontend/dist frontend/node_modules
