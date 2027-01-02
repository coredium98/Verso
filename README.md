# Verso

Verso is a **local-first, zero-telemetry** desktop photo and video organizer, sequential batch stamper, and on-device AI metadata studio for **macOS** (Apple macOS 27 Liquid Glass + Apple Neural Engine) and **Windows** (Windows 11 Fluent / Tauri 2 + Rust).

Photos never leave the computer. Four things use the network: the text of a place goes to OpenStreetMap when you ask for that search, the update check, which can be turned off, asks GitHub for the latest version, on a Mac, the map of the overview comes from Apple, which receives the region that it shows, and the model that describes photos comes from Hugging Face, only when you ask for it.

Verso changes nothing in a folder until you ask: names and numbers stay as they are. What you write about one photo is saved by itself, every change can be undone, and the menu says which one.

Designed for both automated media folders and large family photo digitization archives, Verso combines a lightweight native background watcher with a virtualized visual contact sheet, lossless EXIF/IPTC/XMP metadata editing, 100% offline biometric face clustering, verifiable scan OCR suggestions, natural-language visual search, on-device voice storytelling, and share-ready export.

## Key Features

### 100% On-Device AI Engine (Zero Cloud Risk)

- **Biometric Face Clustering (`ArcFace-R100` on Apple Neural Engine)**: Aligns detected faces to a canonical `112x112` frame and computes 512-D L2-normalized biometric embeddings locally (`~18 ms/face`), grouping recurring unknown faces into one-click batch-assignable clusters (`Who is this?`) and actively matching known people across entire archives.
- **Verifiable Film Date & Verso OCR (`VNRecognizeTextRequest`)**: Detects printed 35mm/APS analog quartz date stamps (`'95 7 30`, `30 7 '95`, including 90°/270° rotated portrait scans) and pairs `_verso` / `_back` / `_dos` back-of-photo notes. Suggestions are **never written automatically**: they appear solely as verifiable, dismissible cards in the side panel when metadata is missing.
- **Roll-Series Neighbor Inference**: Suggests missing dates and places from adjacent numbered frames (`+/- 4` photos in the same scanned roll) for human confirmation before saving.
- **Bilingual Visual Scene Search (`⌘F`)**: Classifies 1,300+ visual scene concepts locally so searching terms like `plage`, `beach`, `chien`, `montagne`, `neige`, or `mariage` finds matching photos even before a single tag is typed.
- **On-Device Voice Storyteller**: Dictate the story of a photo naturally in French or English, on a Mac or on Windows, without any connection; Verso extracts the date, place (with offline GPS lookup), people, and caption, and saves them with the photo. What the photo already says stays: your words are added to its caption, and Verso asks before it replaces a date or a place. The voice itself stays beside the photo as an ordinary sound file (`Chalet-1.jpg` and `Chalet-1.m4a`), follows it when it is renamed, moved, put in the trash or restored, and can be heard without Verso.
- **Describe a Photo**: Proposes one sentence about a photo, in French or English, with the names and the place that it already has. An open model, Qwen3.5-4B, does it on your computer; it takes 3.4 GB, so Verso only downloads it when you ask, and the settings remove it. Verso refuses a sentence with a name or a number that it did not give, and leaves the date to its own field. You use the sentence, add it after the caption that is there, or ignore it: nothing is written without you.
- **Scan Hygiene, Sharpness & Lossless Orientation**: Probes rotated/upside-down portrait scans for 1-click batch lossless EXIF rotation, classifies yellowed/magenta/faded vintage prints for non-destructive batch restoration (on copies), measures the sharpness of each copy to point out the sharpest one in duplicate groups, and caches visual scene feature prints (`VNGenerateImageFeaturePrintRequest` on macOS, 96-D spatial descriptors in Rust on Windows) for instant same-scene date/location propagation (`findVisuallySimilarPhotos`).
- **Photos Without a Date**: Proposes when an undated photo was probably taken ("between 1976 and 1979", or the day of the same event) from the other photos of the same event, the same scene, the people seen together, their age, when they were born or died, the folder and the look of the print. On a Mac, it also points out a Christmas tree or decoration, or a carved pumpkin. A face alone gives a longer period, often about 30 years. The dated photos of the same chalet or the same church are shown for information, and never change the answer. It shows the photos that support the answer, says when the clues are too vague, and never writes a date by itself.
- **Printed Dates**: Reads the orange dates that cameras print on photos, and asks one question for each folder: can they be trusted? The dates are checked day by day and saved together, and those that look wrong are shown first and left out. When `5 7 94` can be July or May, Verso looks at the other photos of the folder, or asks.
- **Same Event**: Groups the photos of one moment (`findFolderTodo`) from the scene, the clothes, the paper of the prints, the day and their place in the folder. When the order of a folder does not help, it proposes nothing (Mac). After a check, they get an album, and share the date and the place that some of them have.
- **Smart Event/Roll Predictions, Offline Captions & Global AI Triage Hub**: Infers verifiable historical dates from folder names, filenames, holidays, seasons, and scanner roll IDs, composes 100% offline FR/EN souvenir captions from Vision tags, people, places, and dates, and puts everything a folder asks from you into one list, **To do**, inside `Aperçu` (including **Approve all high-confidence >= 88%** with full Undo and zero silent writes).
- **Persistent SQLite3 WAL Index & Live Startup Progress**: Looks at new and changed photos once, at low priority, when Verso starts and when they arrive, with progress that can be paused in the sidebar. On a Mac it waits when the battery is in use or the Mac is hot, while keeping subfolder navigation 100% read-only against local SQLite (`verso-index.sqlite`).
- **Crop and Straighten on a Copy**: Levels a photo and keeps the part that matters (`saveCroppedCopy`). The shared Rust core writes the copy on both systems, with its details, its colors and its faces in the right place.
- **Multi-Photo Flatbed Scan Splitting & Vintage Color Restoration**: Automatically detects and straightens multiple paper prints scanned on a single flatbed (`splitFlatbedScan`) and neutralizes faded yellow/magenta casts via an interactive Before/After split-curtain modal (`previewPhotoRestoration` / `saveRestoredPhotoCopy`), leaving master files byte-for-byte untouched.

### Photo Metadata Studio (`Photos`)

- **Lossless EXIF / IPTC / XMP writing**: Updates capture dates (including pre-1970 archival dates), GPS coordinates, city/venue/country, captions, keywords, and face regions without re-encoding image pixels. Original scan dates are preserved automatically.
- **Single smart natural-language date input**: Type dates naturally in English or French (`September 12, 1978`, `juillet 1978`, `1978`, `circa 1965`, `1978-09-12`) or pick from a calendar.
- **Hybrid offline + OpenStreetMap location search**: Instant offline city database with OpenStreetMap Nominatim on demand for museums, parks, and landmarks, plus free-form venue entry.
- **One photo in large (`Space` / double-click) & share-ready export**: It takes the place of the others, with its details beside it. Zoom, move around in it, name the faces and turn it without a loss, or export lightweight JPEG / HEIC copies (`Full`, `4K`, `2048px`) with 100% metadata preserved and filesystem creation/modification dates aligned to historical photo dates.
- **Rapid Archival Triage & Accessibility Modes**: One photo is saved when you leave its field, and `⌘↵` (`Ctrl+↵`) goes to the next undated one. Several photos wait for a button that says how many they are ("Date 7 Photos"). Reuse the previous date & place in one click, and choose **Large Text** in **Settings (`⌘,`)**. The Mac app follows the contrast of macOS; the Windows app also has its own **High Contrast** mode.
- **Protected Originals & Archival Inventory**: Protect all original files against accidental edits, rotations, or renames from Settings while continuing to export copies, restored prints, PDF books, and complete Excel-ready UTF-8 BOM CSV + lossless JSON inventories (`Verso-Inventory.csv` / `Verso-Inventory.json`).
- **Who is it?**: Send photos to relatives as a page to fill in a browser, or as a PDF to print or fill on screen. Verso reads their answers back, shows them to you, and writes the names, dates, places and captions in the photos. A large choice becomes several files that each go through email, and the answers can be read on another computer that has the same photos.
- **What is left to do**: The overview counts the photos without people, date, place or caption, and those whose date is impossible, such as before the birth or after the death of someone in them. A click opens these photos.
- **Names from your contacts**: When you say who is in a photo, Verso suggests the people of Apple Contacts on the Mac. On the Mac and on Windows, it also reads the file that Google Contacts, Outlook or another service exports (vCard or CSV). It keeps only the names and the birth years, on your computer.
- **Birth years from your contacts**: They help to date the photos. As soon as Verso can read your contacts, it takes the years that leave no doubt and follows them when you correct a contact. It only asks when two contacts have the same name, when a photo is older than the birth, or when no contact tells. What you write yourself always wins.
- **Verified backup on another disk**: Choose a disk in Settings and Verso keeps a second copy of your folders there. Every copy is read again and compared with its original. A renamed or moved photo is not copied again: its copy follows. Nothing is ever deleted, since earlier versions go to their own folder, and **Check Every Copy** finds copies and originals that a failing disk damaged. After the first backup, the next ones start by themselves when the disk is connected, then once a day. Photos that are only in iCloud or OneDrive can be included. The backup is made of ordinary folders, readable without Verso. **Restore…** finds the photos that are missing and puts them back at their place, without replacing anything, or copies the photos of the last backup to a folder, for example on a new computer.
- **Memory Map, Decade Timeline & Apple-Editorial PDF Souvenir Album**: Browse clustered GPS pins on the map of Apple (Mac) or on an offline drawing of the world (Windows), filter by decade, and generate editorial-grade PDF family souvenir albums (**Apple Gallery**, **Warm Linen**, **Museum Dark** across **1/page**, **2/page**, and **3-4/page** layouts) locally on macOS and Windows.
- **Works with your other photo apps**: Stars and favorites use the standard `xmp:Rating` field (a favorite has 5 stars, and gets its earlier stars back when it is no longer one), a RAW photo is never modified (its details go in a `.xmp` file beside it), and Photoshop files (`.psd`) are listed with the others. **Open With** lists the installed apps that open the chosen photos, the default one first, like the Finder does, and Verso shows the change as soon as that app saves. One of them can be the app that edits your photos: **Edit in** opens it in one click. The settings say which apps are in the menus, and a new app for photos is offered once.
- **Albums and Apple Photos**: Group photos from any folder in an album without moving the files, or save a search as a smart album that stays up to date. On the Mac, **Send to Apple Photos…** adds copies with their date, place, favorite and album, and updates those that were already sent.
- **Everyday file actions**: Rename a photo, move it to another folder, or put it in the trash from the context menu, the **Photo** menu or the keyboard (`F2`, `⌘⌫` / `Delete`), always with Undo and Redo. Sort by name or date, choose the size of the thumbnails, move with the arrow keys, play videos, and start a slideshow. On the Mac, print photos, 1, 2 or 4 to a page.
- **Ways to look at a folder**: **Icons** and **List** on the Mac. The Windows app also has **Columns** and **Gallery**, and offers the four of them in the Organization tab too.

### Folder Overview (`Aperçu`) & Automated Organization (`Organisation`)

- **One list, "To do"**: Impossible dates, printed dates, events, faces, birth years, suggestions, touch-ups and photos that still have the name of a camera, the most useful first. Each row opens its tool, and nothing moves while you work.
- **Photos to date or to locate first**: One photo for each big event without a date or a place, the easiest one to recognize. After your answer, Verso offers it to the other photos of the event, then shows the next one.
- **Adaptive parent & subfolder analytics**: How many photos have a date, a place, people and a caption, with one click to those that have none, then top places, yearly timeline, circular people portraits, biometric face clusters, and visual duplicate groups. **Merge** the duplicates, one group or all at once: the best one stays and receives the dates, places, people, captions and stars written in the others, which go to the trash. When two copies contradict each other, Verso asks. One undo brings everything back.
- **Zero idle overhead**: A window that nobody uses asks nothing of the processor (0 ms in each second, measured on a Mac with 3000 photos), and in the macOS menu bar Verso keeps no window in memory.
- **Recursive subfolder discovery & safe batch stamping**: When you turn the numbers on, new photos take the name of their folder. Automatically discovers nested subfolders, shows which photos have no number yet, supports whitespace trimming, folder capitalization, multi-series organization, smart root inbox routing, and full batch Undo.

## Repository Layout

```text
Verso/
├── Package.swift                      # Swift 6 package manifest (macOS native daemon)
├── package.json                       # Workspace scripts (lint, typecheck, test, build, hygiene)
├── Makefile                           # Unified developer commands (make check, make install)
├── apps/
│   ├── web/                           # Interface of Windows: React 19 + TypeScript (Vite + Vitest)
│   │   ├── src/bridge/                # Client of the Tauri host
│   │   ├── src/components/            # Overview, Studio, People Clusters, Loupe, Export, Settings
│   │   ├── src/i18n/                  # Bilingual EN / FR catalogs with parity tests
│   │   ├── src/styles/                # Windows 11 Fluent tokens
│   │   └── src/utils/                 # Date parser, voice story parser
│   ├── desktop-macos/                 # Native Swift 6 macOS app & tests
│   │   ├── Sources/VersoMetadata/     # ImageIO EXIF/IPTC/XMP, Vision and ArcFace analysis, OCR, export
│   │   ├── Sources/VersoSystem/       # Watched folders (FSEvents, permissions), on-device Speech dictation
│   │   ├── Sources/VersoApp/          # Native interface: window, sheets, menus, menu bar
│   │   └── Tests/VersoCoreTests/      # Zero-mock Swift Testing unit & integration suite
│   └── desktop-tauri/                 # Rust + Tauri 2 host (Windows)
├── crates/
│   ├── verso-core/                    # Shared Rust engine of both apps: names, history, metadata, index (see ADR 0003)
│   └── verso-ffi/                     # C interface that links the engine into the Swift app
├── shared/schema/commands.json        # Shared IPC contract: every command and event
├── research/                          # Studies behind the suggestions: protocols, trials, failures, scripts
├── third-party/                       # Notices of the programs and models that come with Verso
├── docs/                              # Architecture, IPC protocol, ADRs & measurements
└── scripts/                           # build-core.sh, fetch-exiftool.mjs, fetch-local-models.mjs, fetch-describer.mjs, fetch-models.sh, bundle-app.sh, package-dmg.sh, verify-hygiene.mjs
```

## Download

Each [release](https://github.com/coredium98/Verso/releases/latest) has `Verso-macOS-arm64.dmg` for Macs with Apple silicon and `Verso-Windows-x64-setup.exe` (or `.msi`) for Windows, with their SHA-256 checksums. After the first time, Verso updates itself on a Mac; on Windows, it downloads the installer. The files are not signed by Apple or Microsoft yet, so both systems show a warning the first time.

## What Windows Does Differently

- Verso stays near the clock when its window is closed, and can open with the session.
- **Open with** leads with the default program, like Explorer, and its **Choose another app** takes one photo at a time.
- Faces are found by YuNet and compared by AuraFace, two open models that come with the installer. On public photos of 60 people, they find 79 % of the pairs of photos of one person, but 48 % when 20 years or more separate them: a Mac finds more. See [what is known about these models](third-party/local-models/README.md).
- **Same event** looks at the photos with SigLIP 2, another open model. For photos in order, it finds 22 % of the links between photos of one event, against 30 % on a Mac, and 5 % of its links are wrong. It also points out snow, but not Christmas or Halloween, which only the Mac does.
- HEIC and camera RAW photos open with the formats installed in Windows, and printed dates are read by the text recognition of Windows.
- The Contacts app, HEIC export, printing and the help window are only on the Mac.
- **Tell the story** writes what you say with TinyASR, an open model that comes with the installer. It understands French and English, and makes more mistakes in names than a Mac: Verso gives it the names that your photos already have.

## Quickstart

### Prerequisites

- **macOS**: macOS 14+ with Swift 6 (`Xcode` or Command Line Tools), a stable Rust toolchain, and Node.js 22.22.2+
- **Windows (Tauri)**: Rust toolchain + WebView2 + Node.js 22.22.2+

### Build and Install `Verso.app` (macOS)

```bash
npm install
make check
make install
```

`make check` enforces zero-mock repository hygiene, SemVer manifest parity, Prettier formatting, strict ESLint rules, TypeScript type checking, Vitest frontend suites on the real engine, Rust tests, and Swift Testing suites. `make install` fetches and SHA-256-verifies the compiled on-device Apple Neural Engine face model (`FaceEmbedding.mlmodelc`), builds a signed release bundle, and installs `/Applications/Verso.app`.

### Development Commands

```bash
npm run dev            # Start the interface of Windows in a browser
make core              # Build the shared Rust core and fetch ExifTool and llama.cpp (needed before swift build)
make check             # Run hygiene, format, lint, typecheck, web, Rust, and Swift tests
make app               # Build a local test bundle inside dist.noindex/Verso.app
npx tauri build        # Build the Windows installers, on Windows, from apps/desktop-tauri
make dmg               # Build a drag-and-drop macOS Verso-macOS-arm64.dmg + SHA-256 checksums
make install           # Atomically build, bundle ANE model, and install /Applications/Verso.app
```

## License

MIT

Verso bundles [ExifTool](https://exiftool.org) by Phil Harvey to write photo metadata. ExifTool is free software distributed under the same terms as Perl itself; its own notice is included with the app. To describe photos, it bundles [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT); the model, Qwen3.5-4B (Apache 2.0), is not bundled. See [`third-party/describer`](third-party/describer/README.md).

On Windows, Verso bundles [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT), [YuNet](https://github.com/opencv/opencv_zoo) (MIT), [AuraFace](https://huggingface.co/fal/AuraFace-v1) (Apache 2.0), [SigLIP 2](https://huggingface.co/google/siglip2-base-patch16-224) (Apache 2.0), [TinyASR](https://github.com/dkaraush/tinyasr) (Apache 2.0) and [Silero VAD](https://github.com/snakers4/silero-vad) (MIT). Their notices, and what is not known about the photos they learned from, are in [`third-party/local-models`](third-party/local-models/README.md).
