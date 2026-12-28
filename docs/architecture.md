# Architecture

Verso separates deterministic file-naming rules, macOS operating system adapters, and the visual workbench so each layer can be tested independently or swapped without rewriting the others.

## Module boundaries

1. **`VersoCore` (`macos/Sources/VersoCore`)**
   Pure Swift domain types (`FolderRule`, `SubfolderOverride`, `MediaKind`, `RenameRecord`) and `SequencePlanner`. This target has no `AppKit`, `WebKit`, or disk dependencies. Given a directory path, rule configuration, and filename list, `SequencePlanner` deterministically returns planned renames and explicit skip reason codes (`SkipReasonCode`).

2. **`VersoMetadata` (`macos/Sources/VersoMetadata`)**
   Wraps Apple `ImageIO` (`CGImageSource`) to inspect pixel dimensions, EXIF capture timestamps, device make/model, and GPS coordinates without decoding full bitmap buffers into memory. `MetadataReader` opens only the photos that the shared core does not know yet. `SharedCore` is the Swift entry point to that core, which writes all metadata.

3. **`VersoSystem` (`macos/Sources/VersoSystem`)**
   - `DirectoryTreeWatcher`: subscribes to macOS kernel `FSEvents` (`kFSEventStreamCreateFlagFileEvents`) on a utility dispatch queue. Idle CPU usage is 0.0%.
   - `FileWriteStabilizer`: verifies regular files are non-empty, readable, and stable across a short probe interval before renaming, scheduling automatic retries for in-progress large video copies.
   - `FileSystemRenamer`: executes atomic moves via `FileManager` with destination collision checks.
   - `RuleStore`: persists portable ISO-8601 JSON state at `~/Library/Application Support/Verso/state.json`.

4. **`VersoApp` (`macos/Sources/VersoApp`)**
   Runs as a lightweight menu bar accessory (`NSStatusItem`). `WebWindowController` serves the compiled React frontend over an internal `WKURLSchemeHandler` (`verso://app/index.html`) without opening any localhost network port. When the user closes the window, `WebWindowController` unregisters script handlers and releases the `WKWebView`, terminating WebKit content and GPU helper processes immediately.

5. **`@verso/web` (`web/`)**
   React 19 + TypeScript workbench styled with named Safelight CSS custom properties (`web/src/styles/tokens.css`). Components never access WebKit globals directly; all commands and state subscriptions go through `web/src/bridge/client.ts`.

## Watched folders

`crates/verso-core/src/naming` holds the naming rules: numbers, series, spaces, capitals and the choice of a subfolder. It never touches the disk. `crates/verso-core/src/rules` keeps the settings and the history, and does every rename. `RuleBook` is its only entry point: `RuleBook::call` answers the commands of the interface about watched folders. The Windows app uses it; the macOS app still uses its Swift copy until it is switched over.

- `shared/fixtures/naming-reference.json` holds names and the answers both apps must give. A Swift test and a Rust test check the same file.
- One action at a time renames files. The state is locked only to read or change it, never during work on the disk.
- A rename never replaces a file. The renames of one action share a batch and are undone together.
- Numbering waits until new files stop changing, once for all folders.
- A state file from an earlier version is converted when it is opened (`AppState::upgrade`).

## Photo index

`crates/verso-core/src/photo_index` stores the metadata of the photos and what Verso learned by looking at them in one SQLite file, `verso-index.sqlite`, and finds people, copies and look-alike photos in it. `photo_library.rs` is the only entry point for reading, editing, rotating and following photos, so both apps keep the index and the undo history in step. Each host only looks at the pictures: Vision and Core ML on macOS (`PhotoIndexer.swift`), `ai_engine.rs` elsewhere.

- Metadata belongs to one version of a file (size and modification date). The number of remembered photos is not limited.
- An analysis also belongs to one face model. When either changes, the photo is analyzed again.
- Renames, moves and metadata edits made by Verso keep the analysis and the refused suggestions.
- Every change of the tables raises `SCHEMA_VERSION` and adds a step to `migrate`. A file that cannot be read is set aside as `verso-index.damaged.sqlite`, never deleted.

## Backend portability (Rust / Tauri migration path)

Because `@verso/web` communicates strictly through `VersoBridgeClient.invoke(command, payload)` and `RuleStore` persists standard JSON (`state.json`), migrating the daemon layer to Rust/Tauri only requires implementing the commands listed in `shared/schema/commands.json` in Rust. `client.ts` already includes automatic detection for `window.__TAURI_INTERNALS__`.
