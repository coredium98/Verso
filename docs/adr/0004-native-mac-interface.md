# ADR 0004: A Native Interface on the Mac

## Status

Accepted on December 31, 2026. Done on January 1, 2027 (1.50.0). Supersedes point 1 of [ADR 0001](0001-cross-platform-tauri-and-swift.md) for the Mac, and the web parts of [ADR 0002](0002-apple-hig-and-windows-fluent.md) for the Mac.

## Context

The Mac app shows a web page inside native windows, menus and sheets. The page can look like the Mac, but it does not behave like it: photos cannot be dragged to another app, the headings of a list do not sort, VoiceOver does not say what is selected in the grid, and each habit of the system has to be written again by hand. The owner wants an app that works and is built as if Apple had made it.

[ADR 0003](0003-shared-rust-core.md) already moved the rules to one shared core, so an interface no longer holds much that is worth sharing.

## Decision

1. **The Mac app has no web page.** Its interface is made with AppKit and SwiftUI, and with the components of the system before our own.
2. **Windows keeps the React interface** in `apps/web`, in its Tauri window.
3. **What both interfaces must decide the same way is in the core**: which photos a search finds, how they are sorted, what is missing in a photo. A rule still written in TypeScript moves to Rust with the screen that needs it, and its TypeScript copy is deleted in the same pull request.
4. **One screen at a time.** Verso worked at each version: a native screen replaced its web version on the Mac in the same pull request.
5. **The tests never answer in place of the app.** The tests of the web interface run the real engine on real files (`crates/verso-core/examples/test-engine.rs`).

## Order of the screens

| Step | Screen                                                                       |
| ---- | ---------------------------------------------------------------------------- |
| A    | Photos: grid, list, search, filters (1.44.0), the information panel (1.45.0) |
| B    | One photo in large (1.46.0)                                                  |
| C    | Overview of a folder and its list "To do" (1.47.0)                           |
| D    | Organization and its panel, with the recent activity (1.49.0)                |
| E    | The other dialogs (1.50.0)                                                   |
| F    | `WKWebView` and the web files leave the Mac app (1.50.0)                     |

## Consequences

- A new screen is drawn twice, once for each system. Its rules, its commands and their tests are written once.
- Each interface follows the habits of its system without exceptions for the other one.
- The texts of the native screens are in `AppText.swift` and its extensions. Each line has the French and the English, so that neither can be missing.
- The dialogs are sheets of the window, one at a time, in `Dialogs/`. Those that need one line or one choice share `NameSheet` and `PickSheet`.
- A new folder gets one sheet with everything that can be tidied (spaces, capitals, numbers), in place of three dialogs in a row. Windows still shows them one after the other.
- `MainWindowController` is the only owner of the open folder. `WatchedLibrary` is what the core answers, and it is the only source of the sidebar.
- The core keeps the texts that are not saved yet (`getDrafts`, `saveDraft`), so that closing the window or the app loses nothing.
- A group of photos opened from the overview or from the Organization screen uses the Photos screen itself (`FolderPart`), with its panel, its large view and its menus.
- The map of the overview is the map of Apple (decided on 2026-12-31, 1.48.0). Apple receives the region that it shows, never a photo, and the overview says so. In the page, it is a picture (`MKMapSnapshotter`), because a map that moves takes the scrolling of the page. The large map moves. Windows keeps its offline drawing.
- The Organization screen of the Mac has no grid of photos (decided on 2026-12-31, 1.49.0): the Photos screen already is one. The number of photos without a number opens exactly those photos there. Windows keeps its grid, with the label of each photo.
- `npm run hygiene` refuses a web page in the Mac app and in its tests, and the web interface in its bundle.
- Every icon of the native screens is a symbol of Apple, listed in `Symbol.swift`. `SymbolTests` compares it with the list of macOS. The icon of the app itself stays ours, because Apple forbids its symbols there.
- The web tests need Rust and ExifTool, so they run on the Mac and Windows computers of the CI.
