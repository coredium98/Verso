.PHONY: dev build check test lint format app install clean

dev:
	npm run dev

build:
	npm run build
	swift build -c release

lint:
	npm run lint
	npm run typecheck

test:
	npm test
	swift test

check:
	npm run format:check
	npm run lint
	npm run typecheck
	npm test
	swift test

format:
	npm run format

app:
	./scripts/bundle-app.sh

install:
	./scripts/install-app.sh

clean:
	swift package clean
	rm -rf dist dist.noindex web/dist
