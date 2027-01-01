.PHONY: dev core local-models build check test lint format app dmg install setup-signing clean

dev:
	npm run dev

# Rust core linked by the Swift app, with the bundled ExifTool and llama.cpp.
core:
	./scripts/build-core.sh

# The models of faces of the Windows app. The Rust tests read faces with them.
local-models:
	node scripts/fetch-local-models.mjs

build: core
	npm run build
	./scripts/build-mac.sh

lint:
	npm run lint
	npm run typecheck

test: core local-models
	npm test
	cargo test --workspace --locked
	swift test

check: core local-models
	npm run hygiene
	npm run format:check
	npm run lint
	npm run typecheck
	npm test
	cargo test --workspace --locked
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
