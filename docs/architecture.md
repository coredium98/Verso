# Architecture

Verso has one shared core (Rust) and one interface per system: AppKit and SwiftUI on the Mac, React in a Tauri window on Windows. Rules that do not depend on a system are written once, in the core: see [ADR 0003](adr/0003-shared-rust-core.md). The Mac app has no web page: see [ADR 0004](adr/0004-native-mac-interface.md).

## Module boundaries

1. **`verso-core` (`crates/verso-core`)**
   Naming rules, renames, undo history, saved settings, photo index and metadata edits. Both apps use it. `crates/verso-ffi` exposes it to Swift.

2. **`VersoMetadata` (`apps/desktop-macos/Sources/VersoMetadata`)**
   Looks at pictures with the frameworks of macOS: `ImageIO`, Vision and Core ML. `MetadataReader` opens only the photos that the shared core does not know yet. `SharedCore` is the Swift entry point to that core, which writes all metadata.

3. **`VersoSystem` (`apps/desktop-macos/Sources/VersoSystem`)**
   - `WatchedFolders`: keeps the permission to open folders, reports changes to the core, forwards the commands of the interface, and manages Launch at Login.
   - `DirectoryTreeWatcher`: subscribes to macOS kernel `FSEvents` (`kFSEventStreamCreateFlagFileEvents`) on a utility dispatch queue. Idle CPU usage is 0.0%.

4. **`VersoApp` (`apps/desktop-macos/Sources/VersoApp`)**
   Runs as a lightweight menu bar accessory (`NSStatusItem`). `MainWindowController` owns the window and the open folder, and asks the core for every change. `WindowModel` is what the sidebar, the toolbar and the menus show. `WatchedLibrary` is what the core answers about the folders and the albums. Closing the window releases all of it.
   - `Photos/` is the Photos screen: `PhotoBrowser` holds what is shown and chosen, asks the core for the order (`viewPhotos`), and tells `PhotoGrid` and `PhotoList`. `Inspector/` is the panel that describes the photos, `Overview/` the overview of a folder and `Organize/` its organization. `NoFolderView` is shown before the first folder. `Introduction/` shows the welcome and the news. `WindowModel.screen` decides which one `MainContentController` shows.
   - `FolderCommands` and `PhotoCommands` run what a person chooses in a menu, the toolbar or the sidebar. `WindowToolbar` has two toolbars: one for the folders, one for a photo that is open in large. What needs an answer opens a sheet of `Dialogs/`. Each sheet has a model that talks to the core, and a view.
   - Every text is in `AppText` and its extensions, in French and in English. Every icon is a symbol of Apple, in `Symbol.swift`.

5. **Windows host (`apps/desktop-tauri`)**
   A Tauri 2 window around the React interface and the same core. `folder_watcher.rs` tells the core what changed in the watched folders, `thumbnail_protocol.rs` answers `verso://thumb` with a few threads that serve the latest request first, and `tray.rs` keeps Verso near the clock after its window is closed. HEIC, camera RAW and text recognition come from Windows itself, in `crates/verso-core/src/system_media.rs`. The words that change on Windows are in `apps/web/src/i18n/windows.ts`.

6. **`@verso/web` (`apps/web`)**
   React 19 + TypeScript workbench styled with named CSS custom properties (`apps/web/src/styles/tokens.css`). The interface of Windows. All commands and state subscriptions go through `apps/web/src/bridge/client.ts`. Every dialog uses `components/Dialog.tsx`.

## Watched folders

`crates/verso-core/src/naming` holds the naming rules: numbers, series, spaces, capitals and the choice of a subfolder. It never touches the disk. `crates/verso-core/src/rules` keeps the settings and the history, and does every rename. `RuleBook` is its only entry point: `RuleBook::call` answers the commands of the interface about watched folders. The app itself uses `RuleBook::call_from_host` for menus, permissions and changes on the disk.

- `shared/fixtures/naming-reference.json` holds names and the answers of the first macOS engine. A Rust test checks that they never change.
- A new folder keeps all its names. `isEnabled` of a rule only says that new photos get a number, and is off until the person asks. Every folder is listed, analyzed and followed the same way.
- One action at a time renames files. The state is locked only to read or change it, never during work on the disk.
- A rename never replaces a file. The renames of one action share a batch and are undone together.
- An undone action can be redone (`redoLatestAction`) until another one starts.
- Albums, watched folders and the birth and death years of people are in the history too (`history.rs`), so the interface asks nothing before it removes one: its message has an Undo button. Undo always reverts the latest action, whatever it was, and `steps` in the snapshot names the next one, for the menus.
- A name given in the Finder or in the file explorer is kept (`renamed_elsewhere.rs`). `known_files.rs` keeps the identity that the system gives to each file, so Verso recognizes it at its new path, and its album, its unsaved text and its history follow. This also holds while Verso is on pause, and after a restart.
- `finishChanges` waits for the change that is being written. Both apps ask for it before they quit.
- A move and a trip to the trash are records of the same history (`RecordKind`), so one undo reverts them too. Nothing deletes a photo: `system_trash.rs` uses the trash of the system.
- Numbering waits until new files stop changing, once for all folders. The host reports what changed (`diskChanged`), and the core says when to look again at unfinished files (`lookAgain`).
- Photos are not renamed while their metadata is edited: both hold the same lock.
- A state file from an earlier version is converted when it is opened (`AppState::upgrade`).

## Search, filters and order

`crates/verso-core/src/photo_view` decides which photos a window shows and in which order, with the command `viewPhotos`. It knows words without accents, months in French and in English, people, places, and what a scan shows. Nothing is kept between two calls: on a Mac, a search in 10,000 photos takes about 0.14 second.

## Tests of the interface

`npm test` builds `crates/verso-core/examples/test-engine.rs` and starts it once. `openArchive` (`apps/web/src/__tests__/archive.ts`) then opens a temporary folder with real pictures, and the interface reaches the engine as in the Windows app. `npm run hygiene` refuses a test that answers in place of the engine.

## Photo index

`crates/verso-core/src/photo_index` stores the metadata of the photos and what Verso learned by looking at them in one SQLite file, `verso-index.sqlite`, and finds people, copies and look-alike photos in it. `photo_library.rs` is the only entry point for reading, editing, rotating and following photos, so both apps keep the index and the undo history in step. Each host only looks at the pictures: Vision and Core ML on macOS (`PhotoIndexer.swift`), `ai_engine.rs` elsewhere.

- Metadata belongs to one version of a file (size and modification date). The number of remembered photos is not limited.
- An analysis also belongs to one face model. When either changes, the photo is analyzed again.
- Renames, moves and metadata edits made by Verso keep the analysis and the refused suggestions.
- Every change of the tables raises `SCHEMA_VERSION` and adds a step to `migrate`. A file that cannot be read is set aside as `verso-index.damaged.sqlite`, never deleted.

## Open models on Windows

macOS finds faces and compares pictures with its own tools. Elsewhere, the core does it with open models that ONNX Runtime runs on the processor: `local_models.rs` starts it, `local_faces/` reads the faces and `local_scenes.rs` the place. `scripts/fetch-local-models.mjs` fetches them with their checksums, and the installer puts them in `local-models`, beside the program.

- `finder.rs` finds faces and the places of the eyes, the nose and the mouth with YuNet. The mouth also tells which way is up, for the photos that were scanned on their side.
- `straighten.rs` puts each face upright in a square of 112 pixels, and AuraFace turns it into 512 numbers that are close for the same person.
- `local_scenes.rs` gives a photo to SigLIP 2 once. Its numbers for the whole photo and for nine parts go in the table `settings`, like those of Apple Vision on a Mac.
- `dictation.rs` shows a text while the person speaks, then reads the whole recording again for the final one, which has fewer mistakes. The names of people and places of the folder help to spell it. TinyASR is in `third-party/tinyasr`, because the package of the same name on crates.io has another license (GPL). Its models are only open while someone speaks.
- `introduction.rs` reads the pages that welcome someone, and what is new after an update, from `introduction.json`. Both apps show the same ones. `getIntroduction` only gives what the person has not seen on this computer (`seenVersion` in the state), until `introductionSeen`. An update shows at most four items, and one that only corrects problems shows nothing.
- The models are closed after a minute without use, because they take several hundred megabytes. The telemetry of ONNX Runtime, which its official files have on by default, is turned off before they start, with `ORT_DISABLE_TELEMETRY`: [its call to turn it off comes too late](https://github.com/microsoft/onnxruntime/blob/v1.32.0/docs/Privacy.md) for the first message.
- Each model has its own name in the index and its own limits in `Limits::of`. When the model changes, the photos are analyzed again. The names that the person gave are in the photos, so they stay.
- `scripts/check-installed-app.mjs` starts the Verso that was installed and checks that it reads a photo with its own files, and that the dictation finds its models. The release workflow runs it on both installers before it keeps them.
- Without these files, Verso finds no face and says so in the settings. The Rust tests need them: run `node scripts/fetch-local-models.mjs` once.

**A model that the person adds.** When `arcfaceresnet100-11-int8.onnx` is in `%APPDATA%\io.github.coredium98.Verso\models`, Verso uses it in place of AuraFace, if its SHA-256 is the one of the file that was measured. The license of its training photos is not clear enough, so Verso never shares or downloads this file, and `verify-hygiene.mjs` checks it.

**Still to do on macOS.** The Mac app still installs an ArcFace model with the same question about its license. Before the repository is presented to the public, the Mac must get the same rule: AuraFace by default, and ArcFace only as a file that the person adds.

## The overview of a folder

`FolderOverview.tsx` has three parts: the summary (`overview/StatCards.tsx`), the list "To do" (`overview/FolderTodo.tsx`) and what there is to explore. On a Mac, `OverviewView` shows the same answers with the views of macOS: `FolderOverviewModel` asks the core again after each change, and a click on a person, a year or a place opens that part in the Photos screen.

- The core counts and finds everything. `summarizeFolder` (`photo_view/summary.rs`) says who, when and where, and `findFolderTodo` (`rules/folder_todo.rs`) answers with the whole list: the rows, what each tool needs, and what can be accepted together. A click on a number, a person or a year opens `viewPhotos` with a `slice` (`photo_view/slice.rs`).
- `rules/folder_todo.rs` is the only place that decides which rows the list has and in which order: mistakes first, then the answers that serve many photos, then the suggestions, then the touch-ups. A new kind of question becomes a row there, not a section of the overview.
- A row opens its tool under it, one at a time. The tools (`PrintedDates.tsx`, `KeyPhotos.tsx`, `SameEvents.tsx`, `people/FaceGroups.tsx`, `BirthYears.tsx`, `review/Suggestions.tsx`, `review/Retouches.tsx`) have no title and no frame of their own.
- `hooks/useFolderTodo.ts` asks for the list again when a photo changes or when the person answers, once at a time. A tool waits for the new list before its buttons can be used again. Nothing is filtered or counted in the interface.
- `hooks/useTodoProgress.ts` keeps the order from the first click and sends it with the question, so no row moves while the person works. It stays when they look at some photos and return.
- On a Mac, `ExportController` adds the contacts and the face model to the question. On Windows, `daemon/mod.rs` adds the face model.

## Photos without a date

`photo_index/dating.rs` answers `estimatePhotoDate` with a probable period and the photos that support it, or without a period when the clues are too vague. It runs in the shared core, on this computer only, and writes nothing: the person accepts, corrects or refuses it.

- The other photos of the same precise place, in other folders, are shown and never change the period: no public photo of our studies could measure this clue. A precise place is a named spot, such as a chalet, or a position without any name. A city is never one, and neither is its position, which Verso writes when a person chooses the city in the list. A city typed by hand is recognized when another photo has it as its city. The clue needs 3 dated photos, most of them within 5 years of the middle one.
- Each clue gives a likelihood to each year: the other photos of the same event, the same scene, people seen together, the age of a face, the folder, the look of the print. The clues are multiplied, and the answer is the shortest period that holds 85 % of the result, when it is 40 years or less.
- `Ageing` reads the year of a face: photos where the face looks alike are close in time, and a face that looks like none of them gets a wide answer. It has one set of values for each face model. With AuraFace, on Windows, how the faces look says little and the years of the other photos of the person count the most. Settings learned for AuraFace were tried in [study 9](../research/9-honest-periods/README.md): right more often, but not proved better. Read `measurements.md` before changing these values.
- The possible years start 10 years before the oldest dated photo. Starting at the birth, or earlier, was tried in study 9: it finds no older photo, and a Mac answers less often.
- A folder counts only when most of its dates are close together. A folder of a whole life says nothing about one photo.
- Each clue keeps some doubt, so one wrong date cannot decide alone. A clue that points to other years is shown as such.
- The event of a photo is the group that `find_events` would propose in its folder. A photo for which the person already answered has no event.
- A birth year and a death year, which the person can enter, are firm limits for someone in the photo. For someone in another photo of the event, they only make the years outside less likely, because a group can be wrong. They are saved with the settings, not in the photos.
- `photo_index/season.rs` names Christmas or Halloween when the sign is clear in the photo itself, from the labels of Apple Vision. On Windows it only names snow, from SigLIP 2: the months are told when the photo has a place outside the tropics, because they depend on the half of the world. A sign never changes the years.
- `suggestions/date_problem.rs` finds the impossible dates from the birth and death years (`findFolderTodo` for a folder, `suggestPhotoDetails` for one photo), and only reports what is certain. The person can answer that the date is right (`date_problem:` and the date): it is asked again only if the date changes.
- Only the date a photo was taken counts. The day of a scan or of an edit is never read as that date.

## What a person types, and what Verso suggests

The core reads the texts and makes the suggestions, so the native Mac screens and the web interface give the same answers. No screen has its own rule.

- `suggestions/typed_date.rs` reads a date ("vers 1962", "été 1974", "12/07/1978") and answers with its precision (`readDates`). `known_places.rs` has the towns that Verso knows without a connection (`findKnownPlaces`); `searchPlaces` asks OpenStreetMap, only when the person presses its button. `suggestions/story.rs` sorts a spoken story into the fields (`readStory`).
- A screen sends the typed text itself, as `dateText`, `placeText` and `addedCaptions` in the patch of `applyMetadata`. `rules/host.rs` reads it just before it is written. A text that is no date is refused. An approximate date also leaves a note, such as "Vers 1962", after the caption that the photo already has.
- `suggestPhotoDetails` answers for the chosen photos, and `findFolderTodo` for a folder: the date that the camera printed, the roll, the name of the file or of the folder, the text on the back, and the photos beside. Each suggestion says where it comes from and has a key. `dismissAISuggestions` keeps the keys that the person refused, and Undo gives them back.
- In the web interface, `hooks/useAnswer.ts` is the only way to ask one of these questions while the person works. It forgets the answers that come too late.

A text that is not saved yet waits in the core (`rules/drafts.rs`, `photo-drafts.json`) for the photos it was typed for. It follows them when they are renamed, moved or put back. Each interface keeps a copy, so that a letter never waits for the disk.

The text of **one** photo is saved by itself: when the person leaves the field, accepts a proposal or goes to another photo (`PhotoInspector.save` on a Mac, `hooks/useSavesAlone.ts` on Windows). The text of **several** photos waits for a button that says how many they are, because a mistake there is wide. A date that Verso cannot read stays in its field.

On a Mac, `PhotoInspector` is the model of the native panel: it asks the core what is missing in the chosen photos, and `PhotoEditor` writes in the files. The SwiftUI views only show it. `LargePhotoController` shows the chosen photo in the place of the others: `PhotoBrowser` holds which one, so the panel, the menus and the keys need nothing more.

## Photos of the same event

`photo_index/events.rs` gives `findFolderTodo` the groups of photos of a folder that seem to come from the same moment. It writes nothing: the person checks each group in `SameEventDialog.tsx`.

`printed_date.rs` reads the dates that cameras print, for the Mac and for Windows, and keeps both readings of `5 7 94`. `photo_index/printed_dates.rs` gives `findFolderTodo` the printed dates: it looks at the photos of one folder, not of its subfolders, learns from them whether the day or the month comes first, and points out the dates that look wrong. The answer of the person is kept with the watched folder (`printed_dates` in `rules/model.rs`), so it follows a folder that is renamed.

- Each clue adds to the likelihood that two photos go together, or takes some away: the scene, the clothes of the same people, the paper of the print, the day, the place in the folder. A group must also hold as a whole, so a chain of small likenesses does not join two events.
- A scene is measured against the photo itself: `SceneScale` knows how much this photo usually looks like 300 photos of the library, so a common subject is not taken for a common place.
- The weights were chosen on 26 public events of Wikimedia Commons. On 18 other photographers, 13 % of the links are found when the photos are in order and 10 % of the links are wrong; when they are mixed, 4 % are found and 20 % are wrong. A first learned model was tried and refused: see `measurements.md`.
- `photo_index/event_model.rs` holds a learned model that takes the place of these weights for a folder that one model read, Apple Vision or SigLIP 2, and where at most half of the photos have a date. It compares the pictures, their details, the colors around the people and the breaks between neighbors. It says nothing when neighbors do not look more alike than any two photos: `unclearFolders` names these folders, for the measurements. Its clues are only the scene and the place in the folder, because nothing else decides. Two dates that exclude each other are never in one group.
- `SettingReader.swift` and `photo_index/setting.rs` read what this model needs, in the table `settings` (about 10 KB for each photo). The size of the picture and the version of the vectors are those of the study: changing them changes the results. The weights, `crates/verso-core/models/same-event.bin`, are written by `research/5-same-event-paper/code/export.py`. SigLIP 2 has its own, `same-event-siglip2.bin`, and a stricter limit for a group (0.92 in place of 0.86), written by `research/7-open-models/code/export_windows.py`. The table tells which model read each photo, because the numbers of two models cannot be compared.
- `photo_index/look.rs` reads the clothes and the paper from the small picture of the analysis, on both systems. A photo that was analyzed before the table `looks` existed is only looked at for this, without a new analysis.
- The table `event_answers` keeps what the person said of each photo: `confirmed`, with a number that the photos of one event share, or `refused`. It follows the photos that are renamed. Both answers were kept in the same way before version 1.40.0: these photos are `unknown`, and nothing is proposed for them. A photo with an answer is left out of the next groups.
- `photo_index/shared_place.rs` is the only rule for the place that photos share. It serves the window of an event and the film rolls of `review/Suggestions.tsx` (`findSharedDetails` and `findFolderTodo`), and the place of one photo (`findEventPlace`, in `PlaceCard.tsx`). "Magog" and "Chalet, Magog" agree, and only "Magog" is proposed. Two positions within 200 m are one place, and a position is only given when all the photos agree with it. With different places, nothing is chosen in advance. Only the photos without any place receive one.
- `find_events` also finds the confirmed events where a place was added since. `pred_place:<path>` leaves a photo out of these proposals and of those of its film roll.
- `photo_index/key_photos.rs` picks the photos to date or to locate first (`keyPhotos` of `findFolderTodo`). It keeps the 5 biggest events where no photo has a date, or where none has a place, and shows one photo of each: the one with the most named people, then with the most faces, then the one in the middle. A photo whose sharpness is 12 points below the sharpest one of its event is taken for a blurred one, and is only shown when no sharper one can be. This limit was measured on 300 public photos, in groups of 5 unrelated ones. The white border of a print hides a part of the blur: with a border, a visible blur is found about 9 times in 10, against 1 in 2 with a limit of 20. In return, 17 to 32 % of the sharp photos are left aside for a sharper one. "I don't know" is kept as `key_photo:<path>` and holds for the whole event.
- `KeyPhotos.tsx` writes the answer in the photo on screen only, then opens the window of the event. `useKeyPhotos.ts` keeps that event open until the window closes, even when nothing is missing any more, then goes to the next one. `useEventAnswers.ts` is what this window does, from here and from the row of the events.
- In `PlaceCard.tsx`, the place of the photo beside is only proposed when the event says nothing.
- `suggestions/shared_date.rs` picks the date to share (`findSharedDetails`). An exact day wins over a month, and only the photos without a date receive it.

## The voice of a photo

The recording of a story is `<name>.m4a`, beside the photo, so it can be found and played without Verso.

- `voice.rs` names, copies and reads it. `sidecar.rs` lists the files that follow a photo, the voice and the `.xmp`, and moves them together or not at all. Both systems share this code. `PhotoVoice.tsx` plays the voice on Windows.
- On the Mac, `VoiceStoryController.swift` listens and writes with the speech recognition of Apple, and `VoiceRecorder.swift` records. On Windows, the core does it (`startStory`, `finishStory`): `microphone.rs` listens, `dictation.rs` writes with TinyASR, and `storyteller.rs` joins both and records. Both end with `keepVoice`, which puts the file in place.
- `suggestions/story.rs` sorts the text into the fields for both systems (`readStory`). It receives the people and the caption that the photo already has: it adds to them, and leaves out the sentences that are already there. The forms only fill what is empty. When the photo has another date or another place, or when its caption was completed, they ask (`StoryQuestions` in `InspectorView.swift`, `StoryTeller.tsx`).
- Two photos can have the same name, such as a camera RAW and its JPEG. The voice then stays with the one that keeps this name.
- A new recording replaces the older one, which goes to the trash. Nothing is recorded while the originals are protected, or when several photos are selected.
- Exports do not contain the voice.

## The description of a photo

`crates/verso-core/src/describer/` proposes a sentence about a photo, with Qwen3.5-4B, on both systems. [Study 11](../research/11-photo-descriptions/README.md) says why this model.

- `engine.rs` runs `llama-mtmd-cli` of llama.cpp once for each photo, without any connection, so its 6 GB of memory are free again after each answer. `scripts/fetch-describer.mjs` fetches this program with its checksum. It is in `Contents/Helpers` on the Mac and in `describer` beside the program on Windows, where it uses the graphics card through Vulkan when there is one.
- `download.rs` gets the two files of the model (3.4 GB) from Hugging Face, at a fixed version, only when the person asks. It continues an interrupted download, checks the free space first and the SHA-256 at the end. The files are in `describer`, beside the settings on a Mac and in the local folder of the app on Windows, which a company does not copy to other computers.
- `caption.rs` gives the model the names and the place that the photo already has, or that were just typed. It refuses an answer with a number or a name that it did not give, then asks once more with the refused words. The date stays in its own field. The name of the folder is left out on purpose: with it, the model saw a family in an empty dining room.
- `describePhoto` also answers with the caption that the photo has and the description after it. `DescriptionRow` in `Describer.swift` and `PhotoDescriber.tsx` offer both, and write nothing by themselves.
- The latest request wins. Another photo, or **Stop**, ends the program at once.
- The tests start the real program, and download from a server on the same computer. They never use the network, so no test runs the model itself: `scripts/check-installed-app.mjs --describe` does it on Windows, when the release workflow is started by hand.

## The backup

`crates/verso-core/src/backup/` keeps a second copy of the watched folders in `Verso Backup`, in the folder that the person chose. Both apps share it. Each one only has its own folder chooser and its own screen: `BackupSettings.swift` on the Mac, `BackupSettings.tsx` on Windows.

- A run works on its own thread. The apps ask how far it is (`getBackupStatus`), so the core never calls them. The core also writes the notices, in the language of the person.
- `Verso-Backup.json`, on the backup disk, says what each original was when it was copied: size, date and SHA-256. A run only reads what changed, and photos that have the same size and date as another one. Without this list, it compares the files and recognizes the copies that are good.
- A copy is written in `.verso-partial`, flushed to the disk, read again and compared with the original, and only then gets its place. An interruption never leaves half a file under the name of a photo.
- A renamed photo has the same size, date and content as a copy that lost its original: that copy moves. This also works when all the numbers of a folder shift.
- Nothing is deleted. A copy that is replaced, or whose original is gone, goes to `Earlier versions/<date>` (`Anciennes versions` in French), and only when the whole folder could be read.
- **Check Every Copy** reads every original and every copy again. A bad copy is made again. A photo whose content changed while its date did not is reported, and its earlier copy is kept.
- **Missing Photos…**, in the **Restore** menu (`backup/restore.rs`), finds the photos of the backup that are not in the watched folders anymore: those that left since the latest backup, and those in the earlier versions, by date. Each photo is offered once, in its latest version. A photo that Verso renamed (history), or that has the same content at another place, is not lost.
- When a file is still at the place of a copy, `same_picture.rs` tells an edit from another photo: the end of the file (programs that only change the details leave it), the capture date, then the picture. Another photo comes back beside the current one, as `photo (2).jpg`, with its voice and its `.xmp` file. When nothing tells them apart, as for two videos, the copy stays in the earlier versions.
- Some photos are only **perhaps** there already: a crop, or a photo that another program renamed and changed. They are in their own group, which is not ticked, with the name of the photo that they look like. Every lost photo is compared with the others: by its date, then by its picture when a photo without a known date could be the same one.
- A restored photo is written under a hidden name, read again, compared, and only then gets its place. It never replaces a file, and a damaged copy is reported instead of restored. Its name is protected, so Verso does not number it. A watched folder that is away is not made again.
- **Copy Everything to a Folder…** copies the photos of the last backup to `Restored Photos`, on any computer. It can be started again: what is already there is skipped.
- `Verso-Settings.json` is a copy of the state file: albums, birth and death years and folder rules. Each computer has its own one, so a new computer that continues the backup does not replace the albums of the old one.
- **Bring Back Albums and Settings** (`rules/restore_settings.rs`) adds what is missing and changes nothing else. A folder is recognized by its path, or by its files: after **Copy Everything to a Folder…**, the albums follow the photos to their new place, even from Windows to the Mac. What belongs to a folder that Verso does not watch yet waits for it. A preference comes back when the person has not changed it on this computer. The language and opening with the session stay as they are: they belong to each computer. The history of names comes back for the photos that are there, so these renames can be undone; the trash of another computer cannot.
- Not copied: hidden files and the libraries of other programs. Files that are only in the cloud are listed as missing, unless the person includes them: each one is downloaded, copied, and its space is freed again (`backup/cloud.rs`). When the space cannot be freed, no other file is downloaded.
- The person starts the first backup. The next ones start by themselves when the disk comes, then once a day. The apps call `backUpIfDue` and the core decides. The Mac calls it when a disk is mounted or unmounted, and every five minutes (`AutomaticBackup.swift`). Windows looks every 20 seconds.
- An automatic run needs the list of this computer on the disk: another disk under the same drive letter is left alone.
- When the Finder ejects the disk, the run stops, and continues when the disk comes back.
- Verso says in its window when an automatic run could not finish, when photos may be damaged, and when the last backup is more than 30 days old.

## Questions for the family

`crates/verso-core/src/questionnaire/` writes the page and the PDF, and reads the answers. `rules/questionnaire.rs` connects them to the photos.

- `questionnaires.json`, beside the state file, keeps the path and the faces of the photos behind each code.
- A questionnaire has 50 photos at most, so that it goes through email. A larger choice, up to 500, becomes several questionnaires, each with its own code.
- The page, the PDF and the saved answers also carry a key (`questionnaire/key.rs`): for each photo, its name, its date, its perceptual hash and the place of its faces, but never its folder. Another computer that has the same photos learns the questionnaire from it. A pasted message only has the code: opening the page or the PDF once is then enough.
- `rules/find_photo.rs` finds these photos, and those that another program moved: the same name with the same date or a similar picture, else the only photo that looks the same. When several photos can be the right one, it answers with none. Photos that Verso never analyzed are only recognized by their name.
- The page is one file without any network access. Its answers are plain text (`Photo 1`, `Face 2: Paul`, `Code: …`), which also survives an email. The PDF has form fields with the same names.
- `system_media.rs` opens HEIC and camera RAW photos with ImageIO on the Mac and with Windows Imaging elsewhere, so the core opens the same photos on both.
- `utils/familyAnswers.ts` turns an answer into a patch. It fills empty fields only, and keeps in the story a date that Verso does not understand. Places are looked up offline.

## What was answered once

Verso never asks for what it knows. When you add a question, follow these rules:

- Look in every watched folder (`photos_of_every_folder`), not only in the open one. Faces, names and birth years do.
- Keep a refusal with `dismissAISuggestions`, in the core, so that both apps know it the next time they open.
- An answer can be undone like any change (`rules/answers.rs`). When one click also changes photos or makes an album, send `completesLast` with each part after the first: one undo then takes all of it back.
- What the person asked Verso to make is an answer too: a restored or cropped copy is not one too many (`scans.rs`), and a photo that has its restored copy is not faded anymore.
- Photos that look the same are kept together with `look_alike:<path>`. The group comes back when one of its photos was not in it before.
- A name in the list of people counts even when no face has it: `people.rs` does not ask about the only face that is left.
- Another spelling of a name (`search_key`) is the same person.
- After a command that changes an answer, send the snapshot, so that every open screen asks again.

## Contacts

`crates/verso-core/src/contacts/` reads the file that another service exports: vCard 2.1 to 4.0, or a table (CSV). No account and no password are involved. Only names, nicknames and birth years are kept, in `contacts.json` beside the state file.

- Google documents its columns. Outlook writes them in its own language, so the usual names are recognized in English and in French. A file without any known column is refused with a message.
- Importing again adds only new names, and the birth years that were missing.
- `births.rs` reads the year of a birthday and finds the contacts of a person: by name, by nickname, or by their place in the family. `find_birth` says whether it is sure: the same name, nickname or place in the family, and one year. `rules/contacts.rs` then takes the year (`contact_years` in the settings) and the interface asks nothing. It is only proposed when contacts disagree, when the contact only has a part of the name, or when a photo is older than the birth. A year that the person wrote, erased or refused is never replaced, and a year corrected in the contacts is followed. `findBirthYears` answers for a folder or for some people, and leaves out those whose year is known: `taken` holds what it just took, and the interface then reads the snapshot again. `withoutYear` holds those whose contact has no year. `unknown` names everyone without a year, also when no contact tells it, so the question stays on screen on both systems. The year can also be written by hand.
- `useContacts` looks at everyone in every watched folder. The Mac sends it when Verso receives the permission, when the app opens or comes back in front, and when a contact changes (`ContactYears.swift`). Importing a file does the same on both systems. `linkContact` says that "Maman" is a contact with another name. Choosing another contact removes the year that came from the one before, never a year that the person wrote. `getKnownPerson` tells what is known of someone, to correct it.
- On the Mac, `AppleContactsSearch.swift` adds the birth years of Contacts and the family of the owner's card to the request. The core compares them and does not keep them.
- On Windows, `searchContacts` answers with these names. On the Mac, they come after those of Apple Contacts.

## Other photo programs

Verso shares what it knows through the files, so it needs no plug-in.

- Stars are `xmp:Rating` (0 to 5). Other rating fields are only updated when a photo already has them, so they never disagree. A favorite is a photo with 5 stars: there is no second field. An edit says `favorite`, not a number, and the core keeps the earlier stars of the photo to give them back.
- `sidecar.rs` holds everything about `.xmp` files. A camera RAW photo is never rewritten by a metadata edit: its details go in `<name>.xmp`, which follows each rename, move, trip to the trash and undo. Its fields win over those of the photo. Rotating a RAW photo still changes the orientation in the photo itself.
- `duplicates.rs` plans a merge and `rules/merge.rs` does it. Photos whose hashes differ by 5 bits at most are shown together, but that also brings together photos taken one after the other. So `same_picture::SmallPicture` compares them in gray, 64 points wide, and the exact times of the camera are compared too: when one of them says "another photo", `mayDiffer` is true and the interfaces leave the group unchecked. The limit (0.3) comes from 14 pairs of public photos and 420 copies made from 60 others: the smaller and lighter files stayed under 0.15, and the 4 pairs of different photos gave 0.49 or more. Strong edits and crops can pass the limit: they are only unchecked, never hidden. Apple Photos also keeps exact copies apart from photos that only appear to be the same.
- When another program changes a photo that Verso already read, or its sidecar, `disk_changed` changes the `filesKey` of the folder and the interface lists it again.
- `psd.rs` reads the merged picture that Photoshop saves in a PSD, for Windows. macOS shows it by itself, but older versions do not read its details, so the core does.
- `rules/albums.rs` keeps the albums: paths of chosen photos, or a saved search. `RuleBook::list_media` answers for an album like for a watched folder, so the lists, the suggestions and the exports work the same on both.
- `ApplePhotosSender.swift` decides what Apple Photos receives and never adds a photo twice: the core remembers the identifier that Apple Photos gave to each path. `ApplePhotosLibrary.swift` is the only file that touches the library of the person, so no test opens it.
- `PrivacyAccess.swift` is the only file that asks macOS for Photos, Contacts, the microphone and speech recognition. Call `require()` before using one of them: its `PrivacyRefusal` becomes an alert that opens System Settings. The "Apps" page of the settings shows them in the words of the person: `Permission` joins the microphone and speech recognition into "Dictation".
- "Open With" asks the system which programs open the photos: `open_with.rs` on Windows, `PhotoApps.swift` on macOS. `ContextMenu.tsx` shows them in a submenu on both, and `OpenWithMenu.swift` in the menu bar of the Mac. What the person decides about them is in the core (`rules/photo_apps.rs`): the app that edits photos, the hidden ones, and the names already known, to tell a new one once. It belongs to the computer: `restoreSettings` leaves it out.

## Releases

When `main` has a new version in `package.json`, `auto-release.yml` prepares a pre-release, then calls `release.yml`, which builds the files of both systems, adds them together and makes it the latest release. Verso only looks at the latest one, and `release.rs` only announces it when it has the installer of this system: the button downloads that file. On a Mac, `AppUpdate.swift` replaces the app itself with `Verso-macOS-arm64.zip`: it compares the SHA-256 that GitHub computed, the identifier, the version, the oldest macOS and the signature, then swaps the two apps on the same disk and opens the new one once the old one is gone. A release without a checksum, or an app that cannot change where it is, falls back to the browser. On Windows, `release::open_in_browser` opens it, since the window itself refuses every link. To complete an older release or to try the build, start `release.yml` by hand, with or without a tag.
