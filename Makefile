.PHONY: dev build test format app install clean

dev:
	npm run dev

build:
	npm run build
	swift build -c release

test:
	npm run typecheck
	npm test
	swift test

format:
	npm run format

app:
	./scripts/bundle-app.sh

install: app
	rm -rf /Applications/Verso.app
	cp -R dist/Verso.app /Applications/Verso.app

clean:
	swift package clean
	rm -rf dist web/dist
