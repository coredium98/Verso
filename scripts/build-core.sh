#!/usr/bin/env bash
# Builds the shared Rust core as the static library linked by the Swift macOS app.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

# Same minimum system as Package.swift.
export MACOSX_DEPLOYMENT_TARGET=14.0
cargo build --release --locked -p verso-ffi
node scripts/fetch-exiftool.mjs macos
node scripts/fetch-describer.mjs macos
