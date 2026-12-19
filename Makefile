.PHONY: dev build check test lint format app dmg install setup-signing clean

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
	npm run hygiene
	npm run format:check
	npm run lint
	npm run typecheck
	npm test
	swift test

format:
	npm run format

app:
	./scripts/bundle-app.sh

dmg:
	./scripts/package-dmg.sh

install:
	./scripts/install-app.sh

setup-signing:
	./scripts/setup-codesign.sh

clean:
	swift package clean
	rm -rf dist dist.noindex apps/web/dist
