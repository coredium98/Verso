# ADR 0004: A Native Interface on the Mac

## Status

Accepted on December 31, 2026. In progress: see the order of the screens. Supersedes point 1 of [ADR 0001](0001-cross-platform-tauri-and-swift.md) for the Mac, and the web parts of [ADR 0002](0002-apple-hig-and-windows-fluent.md) for the Mac.

## Context

The Mac app shows a web page inside native windows, menus and sheets. The page can look like the Mac, but it does not behave like it: photos cannot be dragged to another app, the headings of a list do not sort, VoiceOver does not say what is selected in the grid, and each habit of the system has to be written again by hand. The owner wants an app that works and is built as if Apple had made it.

[ADR 0003](0003-shared-rust-core.md) already moved the rules to one shared core, so an interface no longer holds much that is worth sharing.

## Decision

1. **The Mac app has no web page.** Its interface is made with AppKit and SwiftUI, and with the components of the system before our own.
2. **Windows keeps the React interface** in `apps/web`, in its Tauri window.
3. **What both interfaces must decide the same way is in the core**: which photos a search finds, how they are sorted, what is missing in a photo. A rule still written in TypeScript moves to Rust with the screen that needs it, and its TypeScript copy is deleted in the same pull request.
4. **One screen at a time.** Verso works at each version. Until the last screen, the web page stays in the window for what is not native yet, and a native screen replaces its web version on the Mac in the same pull request.
5. **The tests never answer in place of the app.** The tests of the web interface run the real engine on real files (`crates/verso-core/examples/test-engine.rs`).

## Order of the screens

| Step | Screen                                                                       |
| ---- | ---------------------------------------------------------------------------- |
| A    | Photos: grid, list, search, filters (1.44.0), the information panel (1.45.0) |
| B    | One photo in large (1.46.0)                                                  |
| C    | Overview of a folder and its list "To do" (1.47.0)                           |
| D    | Organization and its panel, with the recent activity (1.49.0)                |
| E    | The other dialogs                                                            |
| F    | `WKWebView`, `WebSheets`, `BridgeRouter` and the web files leave the Mac app |

## Consequences

- A new screen is drawn twice, once for each system. Its rules, its commands and their tests are written once.
- Each interface follows the habits of its system without exceptions for the other one.
- The texts of the native screens are in `AppText.swift` and its extensions. Each line has the French and the English, so that neither can be missing.
- Until step E, the web page stays hidden behind the native screens, and shows only when no folder is watched. It only opens the dialogs. The two sides agree on the selection with `showPhotos`, `selectPhotos` and `updateWindow`, and the native side sends each photo that it changed.
- The core keeps the texts that are not saved yet (`getDrafts`, `saveDraft`), so the native panel and the web page show the same ones.
- A group of photos opened from the overview or from the Organization screen uses the Photos screen itself (`FolderPart`), with its panel, its large view and its menus. The web page no longer chooses photos on the Mac.
- The map of the overview is the map of Apple (decided on 2026-12-31, 1.48.0). Apple receives the region that it shows, never a photo, and the overview says so. In the page, it is a picture (`MKMapSnapshotter`), because a map that moves takes the scrolling of the page. The large map moves. Windows keeps its offline drawing.
- The Organization screen of the Mac has no grid of photos (decided on 2026-12-31, 1.49.0): the Photos screen already is one. The number of photos without a number opens exactly those photos there. Windows keeps its grid, with the label of each photo.
- `npm run hygiene` keeps the list of the Mac files that still use a web page (`WEB_LEFT_ON_MAC`). The list only gets shorter: a new web page is refused, and a file that no longer has one must leave the list. Step F is done when it is empty.
- Every icon of the native screens is a symbol of Apple, listed in `Symbol.swift`. `SymbolTests` compares it with the list of macOS. Until step F, the web page on the Mac still draws its own icons. The icon of the app itself stays ours, because Apple forbids its symbols there.
- The web tests need Rust and ExifTool, so they run on the Mac and Windows computers of the CI.
