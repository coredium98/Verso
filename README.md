# Verso

Verso is a lightweight macOS media folder watcher and sequential batch stamper with an on-demand React workbench.

It watches configured folders through macOS `FSEvents` at zero idle CPU cost, stamps incoming photos and videos sequentially (`ABC-1.heic`, `ABC-2.mov`, `ABC-3.jpg`), supports switching active batch prefixes inside any subfolder without altering previously catalogued files, and reads EXIF and GPS metadata natively through Apple `ImageIO`.

## Highlights

- **Zero idle WebView or GPU overhead**: While running in the macOS menu bar, Verso keeps no window or `WKWebView` instance in memory (~12 MB native Swift daemon, 0 GPU helper processes, 0.0% idle CPU). Opening the workbench instantiates the `WKWebView` on demand; closing the window (`Cmd+W`) tears it down immediately and returns memory to the system.
- **Single-instance & clean Spotlight hygiene**: Local builds stage in `dist.noindex/` or `$TMPDIR`, and `make install` atomically installs `/Applications/Verso.app` via `ditto` while pruning stale LaunchServices entries and enforcing `LSMultipleInstancesProhibited`.
- **Recursive subfolder discovery**: Point Verso at a parent directory once. Every existing and newly created subfolder automatically stamps incoming files with that subfolder's name (`ABC-1`, `CDE-1`), or with a custom active batch prefix configured per subfolder.
- **Flexible batch switching**: Switch a folder's active prefix (for example `XYZ` to `CDE`) at any time. Previously stamped batches remain untouched, and you can choose per-prefix counters (`CDE-1`, resuming `XYZ-4` if selected again) or continuous folder-wide numbering (`CDE-4`).
- **Write stabilization**: Large video copies and progressive image writes are checked for size and modification stability before renaming, preventing mid-write mutations.
- **Transport-agnostic UI bridge**: All React UI state flows through a typed JSON-RPC bridge (`web/src/bridge/client.ts`) designed to work unchanged over Swift `WKWebView` today or a Rust/Tauri backend later.

## Repository layout

```text
Verso/
├── Package.swift                 # Swift 6 package manifest
├── package.json                  # Workspace scripts (lint, typecheck, test, build, format)
├── Makefile                      # Unified developer commands (make check, make install)
├── macos/
│   ├── Resources/Info.plist
│   ├── Sources/
│   │   ├── VersoCore/            # Pure deterministic sequence planner & domain models
│   │   ├── VersoMetadata/        # Native ImageIO EXIF / GPS / dimensions inspector
│   │   ├── VersoSystem/          # FSEvents stream, write stabilizer, atomic JSON store
│   │   └── VersoApp/             # Menu bar daemon, custom URL scheme & WKWebView bridge
│   └── Tests/VersoCoreTests/     # Swift Testing unit suite
├── web/
│   ├── eslint.config.js          # ESLint 9 strict TypeScript + React Hooks rules
│   ├── src/
│   │   ├── bridge/client.ts      # Transport-agnostic IPC client
│   │   ├── components/           # Safelight workbench React components
│   │   ├── i18n/                 # Bilingual EN / FR catalogs
│   │   ├── styles/               # Safelight design tokens & layout CSS
│   │   └── __tests__/            # Vitest & React Testing Library unit tests
│   └── vite.config.ts
├── shared/schema/commands.json   # Shared IPC command contract
├── docs/                         # Architecture & IPC protocol documentation
└── scripts/                      # bundle-app.sh, install-app.sh & generate-icon.swift
```

## Quickstart

### Prerequisites

- macOS 14 or newer with Swift 6 (`Xcode` or Command Line Tools)
- Node.js 20 or newer

### Build and install `Verso.app`

```bash
npm install
make check
make install
```

`make check` verifies Prettier formatting, strict ESLint rules, TypeScript types, Vitest frontend tests, and Swift Testing suites. `make install` packages a standalone release bundle in `$TMPDIR` and installs it cleanly to `/Applications/Verso.app`.

### Development commands

```bash
npm run dev            # Start Vite UI preview in browser
make check             # Run all formatting, lint, typecheck, web, and Swift tests
make app               # Build a local test bundle inside dist.noindex/Verso.app
make install           # Atomically build, replace, and register /Applications/Verso.app
```

## License

MIT
