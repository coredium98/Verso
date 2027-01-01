# IPC Protocol

The React UI and native desktop hosts (macOS Swift `WKWebView` and Windows/cross-platform Tauri 2 Rust) communicate over asynchronous JSON messages paired with push notifications and a custom local thumbnail URI scheme.

The canonical machine-checked command contract lives in `shared/schema/commands.json` and is enforced in CI by `apps/web/src/__tests__/ipc-contract-parity.test.ts` across TypeScript, Swift, and Rust.

## Transport bindings

- **macOS Swift (`WKWebView`)**: calls `window.webkit.messageHandlers.verso.postMessage({ command, payload })` and receives `{ "ok": true, "data": ... }` or `{ "ok": false, "error": "..." }`.
- **Windows / Cross-platform (`Tauri 2`)**: calls `window.__TAURI_INTERNALS__.invoke("verso_ipc", { command, payload })`, returning `Result<Value, String>` directly.

## Custom thumbnail scheme (`verso://thumb`)

Thumbnails are served from persistent SHA-256 disk JPEG caches without base64 IPC overhead:

- **macOS (`WKURLSchemeHandler`)**: `verso://thumb?path=<absPath>&size=<px>&mtime=<unixMs>&crop=<x,y,w,h>`
- **Windows (`WebView2` via Tauri 2)**: `http://verso.localhost/thumb?path=<absPath>&size=<px>&mtime=<unixMs>&crop=<x,y,w,h>`

When `mtime` is supplied, responses carry `Cache-Control: public, max-age=31536000, immutable` for zero-latency cache hits.

## Request / response commands

Main commands. `shared/schema/commands.json` holds the complete list.

| Command                    | Payload                                                                                                         | Result                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `getSnapshot`              | `{}`                                                                                                            | `AppSnapshot`                               |
| `pickAndAddFolder`         | `{ targetMode?: "subfolders" \| "directFolder" }`                                                               | `AppSnapshot`                               |
| `updateRule`               | `UpdateRulePayload`                                                                                             | `AppSnapshot`                               |
| `removeRule`               | `{ ruleID: string }`                                                                                            | `AppSnapshot`                               |
| `setSubfolderOverride`     | `SetSubfolderOverridePayload`                                                                                   | `AppSnapshot`                               |
| `removeSubfolderOverride`  | `{ ruleID: string, relativePath: string }`                                                                      | `AppSnapshot`                               |
| `scanRuleNow`              | `{ ruleID: string }`                                                                                            | `AppSnapshot`                               |
| `setGlobalPause`           | `{ paused: boolean }`                                                                                           | `AppSnapshot`                               |
| `setShowMenuBarExtra`      | `{ visible: boolean }`                                                                                          | `AppSnapshot`                               |
| `setLaunchAtLogin`         | `{ enabled: boolean }`                                                                                          | `AppSnapshot`                               |
| `setLanguage`              | `{ language: "fr" \| "en" }`                                                                                    | `AppSnapshot`                               |
| `setPreferences`           | `Partial<PreferencesDTO>`: only what the person changed                                                         | `AppSnapshot`                               |
| `updateWindow`             | `WindowStateDTO`: title, subtitle, tab, selection and folders. A field that is left out keeps its value.        | `{ ok: boolean }`                           |
| `inspectMedia`             | `{ filePath: string }`                                                                                          | `MediaMetadataDTO \| null`                  |
| `listFolderMedia`          | `{ ruleID: string, relativeSubfolderPath?: string \| null, recursive?: boolean, fastOnly?: boolean }`           | `MediaMetadataDTO[]`                        |
| `applyMetadataBatch`       | `{ filePaths: string[], patch: MediaMetadataPatchDTO, undoGroupID?: string }`                                   | `ApplyMetadataBatchResultDTO`               |
| `undoMetadataBatch`        | `{}`                                                                                                            | `ApplyMetadataBatchResultDTO`               |
| `quickLookMedia`           | `{ filePath: string }`                                                                                          | `{ ok: boolean }`                           |
| `revealInFinder`           | `{ path: string }`                                                                                              | `{ ok: boolean }`                           |
| `listPhotoApps`            | `{ filePaths: string[] }`                                                                                       | `PhotoAppDTO[]`                             |
| `openPhotosWith`           | `{ filePaths: string[], appID?: string }`                                                                       | `{ ok: boolean }`                           |
| `copyToClipboard`          | `{ text: string }`                                                                                              | `{ ok: boolean }`                           |
| `clearActivity`            | `{}`                                                                                                            | `AppSnapshot`                               |
| `dismissError`             | `{}`                                                                                                            | `AppSnapshot`                               |
| `reauthorizeFolder`        | `{ ruleID: string }`                                                                                            | `AppSnapshot`                               |
| `openPrivacySettings`      | `{}`                                                                                                            | `{ ok: boolean }`                           |
| `previewWhitespaceCleanup` | `{ ruleID: string, relativeSubfolderPath?: string \| null, kinds?: WhitespaceIssueKind[] }`                     | `WhitespaceCleanupPreviewDTO`               |
| `executeWhitespaceCleanup` | `{ ruleID: string, relativeSubfolderPath?: string \| null, kinds?: WhitespaceIssueKind[] }`                     | `AppSnapshot`                               |
| `previewSeriesAction`      | `SeriesActionPayload`                                                                                           | `SeriesActionPreviewDTO`                    |
| `executeSeriesAction`      | `SeriesActionPayload`                                                                                           | `AppSnapshot`                               |
| `previewCapitalizeFolders` | `{ ruleID: string }`                                                                                            | `CapitalizationPreviewDTO`                  |
| `executeCapitalizeFolders` | `{ ruleID: string, syncFilenames: boolean }`                                                                    | `AppSnapshot`                               |
| `previewNumberExisting`    | `{ ruleID: string, relativeSubfolderPath?: string \| null }`                                                    | `NumberExistingPreviewDTO`                  |
| `executeNumberExisting`    | `{ ruleID: string, relativeSubfolderPath?: string \| null }`                                                    | `AppSnapshot`                               |
| `previewRootInbox`         | `{ ruleID: string }`                                                                                            | `RootInboxPreviewDTO`                       |
| `createSubfolder`          | `{ ruleID: string, folderName: string }`                                                                        | `AppSnapshot`                               |
| `applyRootInboxRouting`    | `ApplyInboxRoutingPayload`                                                                                      | `AppSnapshot`                               |
| `addIgnoredRootPrefix`     | `{ ruleID: string, prefix: string }`                                                                            | `RootInboxPreviewDTO`                       |
| `removeIgnoredRootPrefix`  | `{ ruleID: string, prefix: string }`                                                                            | `RootInboxPreviewDTO`                       |
| `renamePhoto`              | `{ filePath: string, name: string }`                                                                            | `AppSnapshot`                               |
| `movePhotos`               | `{ ruleID: string, filePaths: string[], relativePath: string }`                                                 | `AppSnapshot`                               |
| `trashPhotos`              | `{ filePaths: string[] }`                                                                                       | `AppSnapshot`                               |
| `saveCroppedCopy`          | `{ filePath: string, degrees: number, area: { x, y, width, height } }`                                          | `{ outputPath: string }`                    |
| `undoRename`               | `{ recordID?: string \| null }`                                                                                 | `AppSnapshot`                               |
| `undoLatestBatch`          | `{}`                                                                                                            | `AppSnapshot`                               |
| `undoLatestAction`         | `{}`                                                                                                            | `UndoLatestActionResultDTO`                 |
| `estimatePhotoDate`        | `{ filePath: string }`                                                                                          | `DateEstimateDTO \| null`                   |
| `findEvents`               | `{ ruleID: string, relativeSubfolderPath?: string \| null }`                                                    | `EventsDTO`                                 |
| `answerEvent`              | `{ filePaths: string[], isSameEvent: boolean }`                                                                 | `null`                                      |
| `findEventPlace`           | `{ filePaths: string[] }`                                                                                       | `EventPlaceDTO \| null`                     |
| `findSharedDetails`        | `{ groups: string[][] }`                                                                                        | `SharedDetailsDTO[]`                        |
| `readDates`                | `{ texts: string[] }`                                                                                           | `(TypedDateDTO \| null)[]`                  |
| `readStory`                | `{ text: string, knownPeople: string[] }`                                                                       | `SpokenStoryDTO`                            |
| `getDrafts`                | `{}`                                                                                                            | `TypedDraftDTO[]`                           |
| `saveDraft`                | `TypedDraftDTO`: without any field, the text is forgotten                                                       | `null`                                      |
| `findKnownPlaces`          | `{ text: string }`                                                                                              | `PlaceSuggestionDTO[]`                      |
| `suggestPhotoDetails`      | `{ ruleID: string, relativeSubfolderPath: string \| null, filePaths: string[] }`                                | `PhotoSuggestionsDTO`                       |
| `suggestFolderDetails`     | `{ ruleID: string, relativeSubfolderPath: string \| null, placedWithEvent: string[] }`                          | `FolderSuggestionsDTO`                      |
| `findDateProblems`         | `{ ruleID: string, relativeSubfolderPath: string \| null }`                                                     | `(DateProblemDTO & { filePath: string })[]` |
| `findPrintedDates`         | `{ ruleID: string, relativeSubfolderPath?: string \| null }`                                                    | `PrintedDatesFolderDTO[]`                   |
| `setPrintedDatesChoice`    | `{ folderPath: string, trust: "yes" \| "no" \| "oneByOne" \| null, order: "dayFirst" \| "monthFirst" \| null }` | `AppSnapshot`                               |
| `setBirthYear`             | `{ name: string, year: number \| null }`                                                                        | `AppSnapshot`                               |
| `setBirthYears`            | `{ people: { name: string, year: number }[] }`                                                                  | `AppSnapshot`                               |
| `findBirthYears`           | `{ ruleID?: string, relativeSubfolderPath?: string \| null, names?: string[], ask?: boolean }`                  | `BirthYearsDTO`                             |
| `setDeathYear`             | `{ name: string, year: number \| null }`                                                                        | `AppSnapshot`                               |
| `createAlbum`              | `{ name: string, filePaths?: string[], search?: AlbumSearchDTO }`                                               | `AppSnapshot`                               |
| `renameAlbum`              | `{ albumID: string, name: string }`                                                                             | `AppSnapshot`                               |
| `removeAlbum`              | `{ albumID: string }`                                                                                           | `AppSnapshot`                               |
| `addPhotosToAlbum`         | `{ albumID: string, filePaths: string[] }`                                                                      | `AppSnapshot`                               |
| `removePhotosFromAlbum`    | `{ albumID: string, filePaths: string[] }`                                                                      | `AppSnapshot`                               |
| `sendToApplePhotos`        | `{ filePaths: string[], album: string \| null }`                                                                | `ApplePhotosResultDTO`                      |
| `getPhotoVoice`            | `{ filePath: string, withSound?: boolean }`                                                                     | `PhotoVoiceDTO`                             |
| `removePhotoVoice`         | `{ filePath: string }`                                                                                          | `AppSnapshot`                               |
| `startVoiceDictation`      | `{ language: "fr" \| "en", filePath: string \| null }`                                                          | `VoiceDictationStartResultDTO`              |
| `stopVoiceDictation`       | `{}`                                                                                                            | `VoiceDictationStopResultDTO`               |
| `getBackupStatus`          | `{}`                                                                                                            | `BackupStatusDTO`                           |
| `chooseBackupFolder`       | `{ folderPath?: string }`                                                                                       | `BackupStatusDTO`                           |
| `startBackup`              | `{ checkEverything: boolean }`                                                                                  | `BackupStatusDTO`                           |
| `stopBackup`               | `{}`                                                                                                            | `BackupStatusDTO`                           |
| `setBackupOptions`         | `{ isAutomatic: boolean, includesCloud: boolean }`                                                              | `BackupStatusDTO`                           |
| `findLostPhotos`           | `{}`                                                                                                            | `LostPhotosDTO`                             |
| `restorePhotos`            | `{ moments: string[] }`                                                                                         | `BackupStatusDTO`                           |
| `restoreSettings`          | `{}`                                                                                                            | `BackupStatusDTO`                           |
| `restoreEverything`        | `{ folderPath?: string }`                                                                                       | `BackupStatusDTO`                           |
| `searchPlaces`             | `{ query: string, language: "fr" \| "en" }`                                                                     | `PlaceSuggestionDTO[]`                      |
| `detectFaces`              | `{ filePath: string }`                                                                                          | `FaceRegionDTO[]`                           |
| `searchContacts`           | `{ query: string }`                                                                                             | `string[]`                                  |
| `createQuestionnaire`      | `QuestionnairePayloadDTO`                                                                                       | `QuestionnaireResultDTO`                    |
| `getQuestionnaires`        | `{}`                                                                                                            | `QuestionnaireSummaryDTO[]`                 |
| `readQuestionnaire`        | `AnswerSourceDTO`                                                                                               | `AnsweredQuestionnaireDTO \| null`          |
| `getContactList`           | `{}`                                                                                                            | `ContactListDTO`                            |
| `importContacts`           | `{ filePath?: string }`                                                                                         | `ContactListDTO`                            |
| `clearContacts`            | `{}`                                                                                                            | `ContactListDTO`                            |
| `approveFaceSuggestions`   | `{ approvals: Array<{ filePath: string, faceRegion: FaceRegionDTO }>, undoGroupID?: string }`                   | `ApplyMetadataBatchResultDTO`               |

## Push events (7)

Whenever the native host executes a rename, streams background EXIF/IPTC metadata chunks (`fastOnly: true`), triggers a menu shortcut, or detects drag-and-drop / window focus changes while the workbench window is open, it invokes:

```js
window.__VERSO_PUSH_SNAPSHOT__(snapshot);
window.__VERSO_PUSH_MEDIA_BATCH__(batchEvent);
window.__VERSO_MENU_ACTION__(event);
window.__VERSO_WINDOW_ACTIVE__(isActive);
window.__VERSO_DRAG_HOVER__(isHovering);
window.__VERSO_AI_PROGRESS__(progress);
window.__VERSO_VOICE_TRANSCRIPT__(transcript);
```

When the workbench window is closed, push broadcasts short-circuit at zero cost.
