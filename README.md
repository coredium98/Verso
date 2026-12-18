# Verso

Verso is a **100% local, zero-telemetry** desktop photo and video organizer, sequential batch stamper, and lossless metadata studio for **macOS** (Apple macOS 27 Liquid Glass) and **Windows** (Windows 11 Fluent / Tauri 2).

Designed for both automated media folders and large family photo digitization archives, Verso combines a lightweight native background watcher with a visual contact sheet, lossless EXIF/IPTC/XMP metadata editing, on-device Apple Vision face tagging, smart Finder-style search, and all four canonical macOS Finder views.

## Key Features

### Photo Metadata Studio (`Photos (Verso)`)

- **Lossless EXIF / IPTC / XMP writing**: Updates capture dates (including pre-1970 archival dates), GPS coordinates, city/venue/country, captions, keywords, and face regions without re-encoding image pixels. Original scan dates are preserved automatically.
- **Single smart natural-language date input**: Type dates naturally in English or French (`September 12, 1978`, `juillet 1978`, `1978`, `circa 1965`, `1978-09-12`) or pick from a calendar.
- **Hybrid offline + OpenStreetMap location search**: Instant offline city database enriched with OpenStreetMap Nominatim for museums, parks, and landmarks, plus free-form venue entry.
- **On-device Apple Vision face tagging**: Detects faces locally (`VNDetectFaceRectanglesRequest`), supports manual draggable/resizable face circles, autocompletes read-only from Apple Contacts, and writes standard `XMP mwg-rs:Regions` (Lightroom) alongside searchable `IPTC:Keywords` (Apple Photos).
- **Smart Search & Finder-style Scope Bar (`⌘F`)**: Search by person, place, year, or month (FR/EN) with clickable filter tokens and one-click scope switching between the active subfolder and the entire parent folder.
- **All 4 Apple Finder Views**: Switch seamlessly between **Icons**, **List**, **Columns (Miller)**, and **Gallery** views across both Photos and Organization tabs.

### Folder Overview (`Aperçu`)

- **Adaptive parent & subfolder analytics**: Instant breakdown of total photos, dated/located/tagged coverage, top places, and yearly timeline.
- **People browser & Apple Vision batch suggestions**: Browse circular portraits of identified people, view all photos of a person, and batch-approve on-device Apple Vision face matches (`VNGenerateImageFeaturePrintRequest`) with full Undo support.

### Automated Folder Organization (`Organisation`)

- **Zero idle overhead**: While running in the macOS menu bar, Verso keeps no `WKWebView` in memory (~12 MB native Swift daemon, 0 GPU helper processes, 0.0% idle CPU).
- **Recursive subfolder discovery & visual management**: Automatically discovers nested subfolders, displays individual photo grids with `Numbered` / `Unnumbered` status badges, and supports switching active batch prefixes (`ABC-1`, `CDE-1`) without altering previously catalogued files.
- **Safe cleanup & inbox routing**: Built-in whitespace trimming, folder capitalization, multi-series organizer, generic unknown-prefix inbox routing, write stabilization for large files, and batch Undo.

### Native Desktop Experience

- **Apple macOS 27 Liquid Glass & Windows 11 Fluent**: Warm Matte Paper light mode, Slate Dark mode, System/Light/Dark appearance preference, bilingual EN/FR interface, standard keyboard shortcuts (`⌘F`, `⌘,`, `⌘1/2/3`, `⌘A`, `Space`, `⌘Z`, `⌘R`), and automatic GitHub Releases update notifications in **Settings (`⌘,`)**.

## Repository Layout

```text
Verso/
├── Package.swift                      # Swift 6 package manifest (macOS native daemon)
├── package.json                       # Workspace scripts (lint, typecheck, test, build, format)
├── Makefile                           # Unified developer commands (make check, make install)
├── apps/
│   ├── web/                           # React + TypeScript workbench UI (Vite + Vitest)
│   │   ├── src/bridge/                # Transport-agnostic IPC client (WKWebView & Tauri)
│   │   ├── src/components/            # Overview, Studio, Smart Search, 4 Finder Views, Settings
│   │   ├── src/i18n/                  # Bilingual EN / FR catalogs with parity tests
│   │   ├── src/styles/                # macOS 27 Liquid Glass & Windows 11 Fluent tokens
│   │   └── src/utils/                 # Natural date parser, media search, place search, updates
│   ├── desktop-macos/                 # Native Swift 6 macOS app & tests
│   │   ├── Sources/VersoCore/         # Deterministic sequence planner, cleaners & domain models
│   │   ├── Sources/VersoMetadata/     # Lossless ImageIO EXIF/IPTC/XMP writer & Apple Vision
│   │   ├── Sources/VersoSystem/       # FSEvents watcher, write stabilizer & atomic JSON store
│   │   ├── Sources/VersoApp/          # Menu bar daemon, verso://thumb cache & WKWebView bridge
│   │   └── Tests/VersoCoreTests/      # Swift Testing unit suite
│   └── desktop-tauri/                 # Cross-platform Rust + Tauri 2 backend (Windows & macOS)
├── shared/schema/commands.json        # Shared IPC command contract
├── docs/                              # Architecture, IPC protocol & ADRs
└── scripts/                           # bundle-app.sh, install-app.sh & icon generator
```

## Quickstart

### Prerequisites

- **macOS**: macOS 14+ with Swift 6 (`Xcode` or Command Line Tools) and Node.js 20+
- **Windows (Tauri)**: Rust toolchain + WebView2 + Node.js 20+

### Build and Install `Verso.app` (macOS)

```bash
npm install
make check
make install
```

`make check` runs Prettier formatting checks, strict ESLint rules, TypeScript type checking, Vitest frontend unit tests, and Swift Testing suites. `make install` packages a release bundle and installs `/Applications/Verso.app`.

### Development Commands

```bash
npm run dev            # Start Vite UI preview in browser
make check             # Run format, lint, typecheck, web tests, and Swift tests
make app               # Build a local test bundle inside dist.noindex/Verso.app
make install           # Atomically build, replace, and register /Applications/Verso.app
```

## License

MIT
