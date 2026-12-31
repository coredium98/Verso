# ADR 0001: Dual-Host Architecture (Swift macOS + Tauri 2 Rust for Windows & macOS)

## Status

Accepted. Point 3 is superseded by [ADR 0003](0003-shared-rust-core.md). Point 1 is superseded for the Mac by [ADR 0004](0004-native-mac-interface.md).

## Context

Verso started as a lightweight, native Swift 6 macOS application hosting a React 19 + TypeScript UI over a typed JSON bridge (`versoBridge`). Expanding Verso to Windows 11 requires sharing 100% of the UI and core domain logic (sequential renaming, cleanup, natural date parsing, hybrid place search, batch metadata editing) while keeping memory footprint low (~40 MB RAM) and avoiding Electron's Chromium overhead.

## Decision

1. **Single Shared Frontend (`apps/web/`)**: React 19 + TypeScript communicates exclusively through `apps/web/src/bridge/client.ts`, which transparently dispatches to `window.webkit.messageHandlers.verso` (Swift macOS shell) or `window.__TAURI_INTERNALS__.invoke` (Tauri 2 Rust shell).
2. **Native macOS Host (`apps/desktop-macos/`)**: Remains intact for macOS-specific capabilities (Apple Vision face detection, Apple Contacts read-only autocomplete, Quick Look, native ImageIO lossless writes, FSEvents).
3. **Cross-Platform Rust + Tauri 2 Host (`apps/desktop-tauri/`)**: Implements the shared core engine (`verso_core`: filename parsing, sequence planning, whitespace/capitalization normalization, recursive media listing, ExifTool metadata writer, and `notify` filesystem watcher) targeting Windows 11 (`.msi`/`.exe`) and macOS (`.dmg`).

## Consequences

- Zero UI duplication between macOS and Windows.
- Automated GitHub Actions CI validates Web, Swift (`xcode-27`), and Rust (`macos-15` + `windows-latest`) on every pull request.
