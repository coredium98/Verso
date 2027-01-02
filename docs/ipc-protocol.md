# IPC Protocol

The React interface and its Tauri 2 host on Windows communicate over asynchronous JSON messages paired with push notifications and a custom local thumbnail URI scheme. The Mac app has no web page: its native screens call the same commands of the core directly, with the same JSON (`SharedCore`).

The canonical machine-checked command contract lives in `shared/schema/commands.json` and is enforced in CI by `apps/web/src/__tests__/ipc-contract-parity.test.ts` across TypeScript and Rust.

## Transport

The interface calls `window.__TAURI_INTERNALS__.invoke("verso_ipc", { command, payload })`, returning `Result<Value, String>` directly.

## Custom thumbnail scheme (`verso://thumb`)

Thumbnails are served from persistent SHA-256 disk JPEG caches without base64 IPC overhead:

WebView2 reads them at `http://verso.localhost/thumb?path=<absPath>&size=<px>&mtime=<unixMs>&crop=<x,y,w,h>`

When `mtime` is supplied, responses carry `Cache-Control: public, max-age=31536000, immutable` for zero-latency cache hits.

## Request / response commands

Main commands. `shared/schema/commands.json` holds the complete list.

| Command                    | Payload                                                                                                         | Result                               |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `getSnapshot`              | `{}`                                                                                                            | `AppSnapshot`                        |
| `pickAndAddFolder`         | `{ targetMode?: "subfolders" \| "directFolder" }`                                                               | `AppSnapshot`                        |
| `updateRule`               | `UpdateRulePayload`                                                                                             | `AppSnapshot`                        |
| `removeRule`               | `{ ruleID: string }`                                                                                            | `AppSnapshot`                        |
| `setSubfolderOverride`     | `SetSubfolderOverridePayload`                                                                                   | `AppSnapshot`                        |
| `removeSubfolderOverride`  | `{ ruleID: string, relativePath: string }`                                                                      | `AppSnapshot`                        |
| `scanRuleNow`              | `{ ruleID: string }`                                                                                            | `AppSnapshot`                        |
| `setGlobalPause`           | `{ paused: boolean }`                                                                                           | `AppSnapshot`                        |
| `setShowMenuBarExtra`      | `{ visible: boolean }`                                                                                          | `AppSnapshot`                        |
| `setLaunchAtLogin`         | `{ enabled: boolean }`                                                                                          | `AppSnapshot`                        |
| `setLanguage`              | `{ language: "fr" \| "en" }`                                                                                    | `AppSnapshot`                        |
| `setPreferences`           | `Partial<PreferencesDTO>`: only what the person changed                                                         | `AppSnapshot`                        |
| `setWindowTitle`           | `{ title: string }`                                                                                             | `{ ok: boolean }`                    |
| `inspectMedia`             | `{ filePath: string }`                                                                                          | `MediaMetadataDTO \| null`           |
| `listFolderMedia`          | `{ ruleID: string, relativeSubfolderPath?: string \| null, recursive?: boolean, fastOnly?: boolean }`           | `MediaMetadataDTO[]`                 |
| `applyMetadataBatch`       | `{ filePaths: string[], patch: MediaMetadataPatchDTO, undoGroupID?: string }`                                   | `ApplyMetadataBatchResultDTO`        |
| `undoMetadataBatch`        | `{}`                                                                                                            | `ApplyMetadataBatchResultDTO`        |
| `quickLookMedia`           | `{ filePath: string }`                                                                                          | `{ ok: boolean }`                    |
| `revealInFinder`           | `{ path: string }`                                                                                              | `{ ok: boolean }`                    |
| `listPhotoApps`            | `{ filePaths: string[] }`                                                                                       | `PhotoAppDTO[]`                      |
| `openPhotosWith`           | `{ filePaths: string[], appID?: string }`                                                                       | `{ ok: boolean }`                    |
| `copyToClipboard`          | `{ text: string }`                                                                                              | `{ ok: boolean }`                    |
| `clearActivity`            | `{}`                                                                                                            | `AppSnapshot`                        |
| `dismissError`             | `{}`                                                                                                            | `AppSnapshot`                        |
| `reauthorizeFolder`        | `{ ruleID: string }`                                                                                            | `AppSnapshot`                        |
| `previewWhitespaceCleanup` | `{ ruleID: string, relativeSubfolderPath?: string \| null, kinds?: WhitespaceIssueKind[] }`                     | `WhitespaceCleanupPreviewDTO`        |
| `executeWhitespaceCleanup` | `{ ruleID: string, relativeSubfolderPath?: string \| null, kinds?: WhitespaceIssueKind[] }`                     | `AppSnapshot`                        |
| `previewSeriesAction`      | `SeriesActionPayload`                                                                                           | `SeriesActionPreviewDTO`             |
| `executeSeriesAction`      | `SeriesActionPayload`                                                                                           | `AppSnapshot`                        |
| `previewCapitalizeFolders` | `{ ruleID: string }`                                                                                            | `CapitalizationPreviewDTO`           |
| `executeCapitalizeFolders` | `{ ruleID: string, syncFilenames: boolean }`                                                                    | `AppSnapshot`                        |
| `previewNumberExisting`    | `{ ruleID: string, relativeSubfolderPath?: string \| null }`                                                    | `NumberExistingPreviewDTO`           |
| `executeNumberExisting`    | `{ ruleID: string, relativeSubfolderPath?: string \| null, onlyCameraNames?: boolean }`                         | `AppSnapshot`                        |
| `previewRootInbox`         | `{ ruleID: string }`                                                                                            | `RootInboxPreviewDTO`                |
| `createSubfolder`          | `{ ruleID: string, folderName: string }`                                                                        | `AppSnapshot`                        |
| `applyRootInboxRouting`    | `ApplyInboxRoutingPayload`                                                                                      | `AppSnapshot`                        |
| `addIgnoredRootPrefix`     | `{ ruleID: string, prefix: string }`                                                                            | `RootInboxPreviewDTO`                |
| `removeIgnoredRootPrefix`  | `{ ruleID: string, prefix: string }`                                                                            | `RootInboxPreviewDTO`                |
| `renamePhoto`              | `{ filePath: string, name: string }`                                                                            | `AppSnapshot`                        |
| `movePhotos`               | `{ ruleID: string, filePaths: string[], relativePath: string }`                                                 | `AppSnapshot`                        |
| `trashPhotos`              | `{ filePaths: string[] }`                                                                                       | `AppSnapshot`                        |
| `planDuplicateMerges`      | `{ groups: { keep: string[], leave: string[], answers: WrittenDetailDTO[] }[] }`                                | `MergePlanDTO[]`                     |
| `mergeDuplicates`          | `{ groups: { keep: string[], leave: string[], answers: WrittenDetailDTO[] }[] }`                                | `AppSnapshot`                        |
| `saveCroppedCopy`          | `{ filePath: string, degrees: number, area: { x, y, width, height } }`                                          | `{ outputPath: string }`             |
| `undoRename`               | `{ recordID?: string \| null }`                                                                                 | `AppSnapshot`                        |
| `undoLatestAction`         | `{}`                                                                                                            | `ReplayedActionDTO`                  |
| `redoLatestAction`         | `{}`                                                                                                            | `ReplayedActionDTO`                  |
| `summarizeFolder`          | `{ ruleID: string, relativeSubfolderPath: string \| null }`                                                     | `FolderSummaryDTO`                   |
| `findFolderTodo`           | `{ ruleID: string, relativeSubfolderPath: string \| null, kept?: TodoKind[] }`                                  | `FolderTodoDTO`                      |
| `estimatePhotoDate`        | `{ filePath: string }`                                                                                          | `DateEstimateDTO \| null`            |
| `answerEvent`              | `{ filePaths: string[], isSameEvent: boolean, completesLast?: boolean }`                                        | `null`                               |
| `dismissAISuggestions`     | `{ keys: string[], completesLast?: boolean }`                                                                   | `{ dismissedCount: number }`         |
| `restoreSuggestions`       | `{}`                                                                                                            | `AppSnapshot`                        |
| `forgetInboxFolder`        | `{ ruleID: string, word: string }`                                                                              | `AppSnapshot`                        |
| `findEventPlace`           | `{ filePaths: string[] }`                                                                                       | `EventPlaceDTO \| null`              |
| `findSharedDetails`        | `{ groups: string[][] }`                                                                                        | `SharedDetailsDTO[]`                 |
| `readDates`                | `{ texts: string[] }`                                                                                           | `(TypedDateDTO \| null)[]`           |
| `getIntroduction`          | `{ page?: "welcome" \| "news" }`: without it, what the person has not seen yet                                  | `IntroductionDTO \| null`            |
| `introductionSeen`         | `{}`                                                                                                            | `AppSnapshot`                        |
| `getDrafts`                | `{}`                                                                                                            | `TypedDraftDTO[]`                    |
| `saveDraft`                | `TypedDraftDTO`: without any field, the text is forgotten                                                       | `null`                               |
| `findKnownPlaces`          | `{ text: string }`                                                                                              | `PlaceSuggestionDTO[]`               |
| `suggestPhotoDetails`      | `{ ruleID: string, relativeSubfolderPath: string \| null, filePaths: string[] }`                                | `PhotoSuggestionsDTO`                |
| `setPrintedDatesChoice`    | `{ folderPath: string, trust: "yes" \| "no" \| "oneByOne" \| null, order: "dayFirst" \| "monthFirst" \| null }` | `AppSnapshot`                        |
| `setBirthYear`             | `{ name: string, year: number \| null }`                                                                        | `AppSnapshot`                        |
| `setBirthYears`            | `{ people: { name: string, year: number }[] }`                                                                  | `AppSnapshot`                        |
| `findBirthYears`           | `{ ruleID?: string, relativeSubfolderPath?: string \| null, names?: string[] }`                                 | `BirthYearsDTO`                      |
| `getKnownPerson`           | `{ name: string }`                                                                                              | `KnownPersonDTO`                     |
| `linkContact`              | `{ name: string, contact: string }`                                                                             | `AppSnapshot`                        |
| `getKnownPeople`           | `{}`                                                                                                            | `string[]`                           |
| `setDeathYear`             | `{ name: string, year: number \| null }`                                                                        | `AppSnapshot`                        |
| `createAlbum`              | `{ name: string, filePaths?: string[], search?: AlbumSearchDTO, completesLast?: boolean }`                      | `AppSnapshot`                        |
| `renameAlbum`              | `{ albumID: string, name: string }`                                                                             | `AppSnapshot`                        |
| `changeAlbumSearch`        | `{ albumID: string, search: AlbumSearchDTO }`                                                                   | `AppSnapshot`                        |
| `removeAlbum`              | `{ albumID: string }`                                                                                           | `AppSnapshot`                        |
| `addPhotosToAlbum`         | `{ albumID: string, filePaths: string[] }`                                                                      | `AppSnapshot`                        |
| `removePhotosFromAlbum`    | `{ albumID: string, filePaths: string[] }`                                                                      | `AppSnapshot`                        |
| `getPhotoVoice`            | `{ filePath: string, withSound?: boolean }`                                                                     | `PhotoVoiceDTO`                      |
| `startStory`               | `{ filePath: string \| null, names: string[] }` (Windows)                                                       | `boolean`: the voice is recorded too |
| `finishStory`              | `{}` (Windows)                                                                                                  | `ToldStoryDTO`                       |
| `readStory`                | `{ text: string, knownPeople: string[], photo: { people: string[], caption: string } }`                         | `SpokenStoryDTO`                     |
| `getDescriberStatus`       | `{}`                                                                                                            | `DescriberStatusDTO`                 |
| `downloadDescriber`        | `{}`                                                                                                            | `DescriberStatusDTO`                 |
| `stopDescriberDownload`    | `{}`                                                                                                            | `DescriberStatusDTO`                 |
| `removeDescriber`          | `{}`                                                                                                            | `DescriberStatusDTO`                 |
| `describePhoto`            | `{ filePath: string, people: string[], place: string, caption: string }`                                        | `PhotoDescriptionDTO`                |
| `stopDescribing`           | `{}`                                                                                                            | `null`                               |
| `removePhotoVoice`         | `{ filePath: string }`                                                                                          | `AppSnapshot`                        |
| `getBackupStatus`          | `{}`                                                                                                            | `BackupStatusDTO`                    |
| `chooseBackupFolder`       | `{ folderPath?: string }`                                                                                       | `BackupStatusDTO`                    |
| `startBackup`              | `{ checkEverything: boolean }`                                                                                  | `BackupStatusDTO`                    |
| `stopBackup`               | `{}`                                                                                                            | `BackupStatusDTO`                    |
| `setBackupOptions`         | `{ isAutomatic: boolean, includesCloud: boolean }`                                                              | `BackupStatusDTO`                    |
| `findLostPhotos`           | `{}`                                                                                                            | `LostPhotosDTO`                      |
| `restorePhotos`            | `{ moments: string[] }`                                                                                         | `BackupStatusDTO`                    |
| `restoreSettings`          | `{}`                                                                                                            | `BackupStatusDTO`                    |
| `restoreEverything`        | `{ folderPath?: string }`                                                                                       | `BackupStatusDTO`                    |
| `searchPlaces`             | `{ query: string, language: "fr" \| "en" }`                                                                     | `PlaceSuggestionDTO[]`               |
| `detectFaces`              | `{ filePath: string }`                                                                                          | `FaceRegionDTO[]`                    |
| `searchContacts`           | `{ query: string }`                                                                                             | `string[]`                           |
| `createQuestionnaire`      | `QuestionnairePayloadDTO`                                                                                       | `QuestionnaireResultDTO`             |
| `getQuestionnaires`        | `{}`                                                                                                            | `QuestionnaireSummaryDTO[]`          |
| `readQuestionnaire`        | `AnswerSourceDTO`                                                                                               | `AnsweredQuestionnaireDTO \| null`   |
| `getContactList`           | `{}`                                                                                                            | `ContactListDTO`                     |
| `importContacts`           | `{ filePath?: string }`                                                                                         | `ContactListDTO`                     |
| `clearContacts`            | `{}`                                                                                                            | `ContactListDTO`                     |
| `approveFaceSuggestions`   | `{ approvals: Array<{ filePath: string, faceRegion: FaceRegionDTO }>, undoGroupID?: string }`                   | `ApplyMetadataBatchResultDTO`        |

## Push events (4)

Whenever the native host executes a rename, streams background EXIF/IPTC metadata chunks (`fastOnly: true`), analyzes photos, or writes what a person says, it invokes:

```js
window.__VERSO_PUSH_SNAPSHOT__(snapshot);
window.__VERSO_PUSH_MEDIA_BATCH__(batchEvent);
window.__VERSO_AI_PROGRESS__(progress);
window.__VERSO_STORY_PROGRESS__(story); // what was said so far, and whether the microphone still listens
```

When the workbench window is closed, push broadcasts short-circuit at zero cost.
