# IPC Protocol

The React UI and native daemon communicate over asynchronous JSON messages paired with push snapshot and window lifecycle notifications.

## Request / response commands

In Swift (`WKWebView`), calls go through `window.webkit.messageHandlers.verso.postMessage({ command, payload })` and return `{ "ok": true, "data": ... }` or `{ "ok": false, "error": "..." }`.

| Command                   | Payload                                           | Result                     |
| ------------------------- | ------------------------------------------------- | -------------------------- |
| `getSnapshot`             | `{}`                                              | `AppSnapshot`              |
| `pickAndAddFolder`        | `{ targetMode?: "subfolders" \| "directFolder" }` | `AppSnapshot`              |
| `updateRule`              | `UpdateRulePayload`                               | `AppSnapshot`              |
| `removeRule`              | `{ ruleID: string }`                              | `AppSnapshot`              |
| `setSubfolderOverride`    | `SetSubfolderOverridePayload`                     | `AppSnapshot`              |
| `removeSubfolderOverride` | `{ ruleID: string, relativePath: string }`        | `AppSnapshot`              |
| `scanRuleNow`             | `{ ruleID: string }`                              | `AppSnapshot`              |
| `setGlobalPause`          | `{ paused: boolean }`                             | `AppSnapshot`              |
| `setShowMenuBarExtra`     | `{ visible: boolean }`                            | `AppSnapshot`              |
| `setLaunchAtLogin`        | `{ enabled: boolean }`                            | `AppSnapshot`              |
| `setLanguage`             | `{ language: "fr" \| "en" }`                      | `AppSnapshot`              |
| `setWindowTitle`          | `{ title: string }`                               | `{ ok: boolean }`          |
| `inspectMedia`            | `{ filePath: string }`                            | `MediaMetadataDTO \| null` |
| `quickLookMedia`          | `{ filePath: string }`                            | `{ ok: boolean }`          |
| `revealInFinder`          | `{ path: string }`                                | `{ ok: boolean }`          |
| `clearActivity`           | `{}`                                              | `AppSnapshot`              |

## Push events

Whenever `FSEvents` executes a rename, discovers a newly created subfolder, triggers a native menu bar shortcut, or detects Finder drag-and-drop / window key focus changes while the workbench window is open, the daemon invokes:

```js
window.__VERSO_PUSH_SNAPSHOT__(snapshot);
window.__VERSO_MENU_ACTION__(event);
window.__VERSO_WINDOW_ACTIVE__(isActive);
window.__VERSO_DRAG_HOVER__(isHovering);
```

When the workbench window is closed, push broadcasts short-circuit at zero cost.
