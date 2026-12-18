# Changelog

All notable changes to Verso are documented in this file.

## [Unreleased]

### Added

- Cross-platform Rust + Tauri 2 backend scaffold (`src-tauri/`) for Windows 11 and macOS parity (`verso-core` sequence planner, atomic metadata writer via ExifTool, and file watcher).
- Adaptive Apple HIG (macOS Light/Dark + Increase Contrast) and Windows 11 Fluent Design (`Segoe UI Variable`, Fluent radii, platform shortcut conventions) design tokens.
- Enterprise repository governance (`CONTRIBUTING.md`, `SECURITY.md`, `docs/adr/`, Dependabot, and multi-OS CI + Release workflows).
- Studio Verso batch metadata editor (`Photos (Verso)`): visual contact sheet across recursive nested subfolders, single natural-language date input (supporting pre-1970 scanned photos), unified local + OpenStreetMap place/museum search, current metadata inspector with missing-field filters, and lossless EXIF/IPTC/XMP writing with batch Undo.
- Apple Vision on-device face detection, manual draggable face circles, read-only Apple Contacts autocomplete, and lossless XMP `mwg-rs` face region persistence.

## [0.1.0] - 2026-12-16

### Added

- Native Swift 6 macOS daemon (`VersoCore`, `VersoSystem`, `VersoMetadata`, `VersoApp`) paired with a React 19 + TypeScript UI.
- Real-time FSEvents folder watching with sequential renaming (`perPrefix` and `perFolder` counters), atomic Undo batches, stray-space cleanup, folder capitalization, multi-series organizer, and smart root inbox routing.
