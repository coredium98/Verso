import Foundation
import Testing
@testable import VersoCore
@testable import VersoSystem

@Suite("SequencePlanner & FileSystemRenamer Tests")
struct SequencePlannerTests {
    @Test("Subfolder mode uses each subfolder name across mixed photo and video extensions")
    func subfolderDefaultNamingAcrossMixedExtensions() {
        let rule = FolderRule(
            folderPath: "/Archive/Media",
            targetMode: .subfolders,
            counterScope: .perPrefix
        )

        let plan = SequencePlanner.planDirectory(
            rule: rule,
            directoryPath: "/Archive/Media/ABC",
            existingFilenames: [
                ".DS_Store",
                "ABC-1.heic",
                "IMG_0091.jpg",
                "CLIP_0092.mov",
                "notes.pdf"
            ]
        )

        #expect(plan.activePrefix == "ABC")
        #expect(plan.renames.count == 2)
        #expect(plan.renames[0].originalFilename == "CLIP_0092.mov")
        #expect(plan.renames[0].newFilename == "ABC-2.mov")
        #expect(plan.renames[1].originalFilename == "IMG_0091.jpg")
        #expect(plan.renames[1].newFilename == "ABC-3.jpg")

        let skipReasons = Dictionary(uniqueKeysWithValues: plan.skips.map { ($0.filename, $0.reason) })
        #expect(skipReasons[".DS_Store"] == .hiddenOrTemporaryFile)
        #expect(skipReasons["ABC-1.heic"] == .alreadyMatchesActivePrefix)
        #expect(skipReasons["notes.pdf"] == .unsupportedMediaKind)
    }

    @Test("Root files are ignored when rule is in subfolders mode")
    func rootFilesIgnoredInSubfolderMode() {
        let rule = FolderRule(
            folderPath: "/Archive/Media",
            targetMode: .subfolders
        )

        let plan = SequencePlanner.planDirectory(
            rule: rule,
            directoryPath: "/Archive/Media",
            existingFilenames: ["IMG_0001.jpg"]
        )

        #expect(plan.renames.isEmpty)
        #expect(plan.skips == [PlannedSkip(filename: "IMG_0001.jpg", reason: .rootFileIgnoredInSubfolderMode)])
    }

    @Test("Switching batch prefix XYZ -> CDE -> XYZ preserves prior batches and continues each counter in perPrefix mode")
    func switchingBatchPrefixesPerPrefixMode() {
        let override = SubfolderOverride(
            relativePath: "Album/Prints",
            customPrefix: "CDE",
            knownPrefixes: ["XYZ", "CDE"],
            baselineFilenames: ["legacy-scan.tif"]
        )
        let rule = FolderRule(
            folderPath: "/Archive",
            targetMode: .subfolders,
            counterScope: .perPrefix,
            subfolderOverrides: ["Album/Prints": override]
        )

        // Step 1: Folder already has XYZ-1..3 and a baseline file; dropping two new files starts CDE-1, CDE-2.
        let planCDE = SequencePlanner.planDirectory(
            rule: rule,
            directoryPath: "/Archive/Album/Prints",
            existingFilenames: [
                "legacy-scan.tif",
                "XYZ-1.jpg",
                "XYZ-2.jpg",
                "XYZ-3.tif",
                "scan_a.jpg",
                "scan_b.png"
            ]
        )

        #expect(planCDE.activePrefix == "CDE")
        #expect(planCDE.renames.map(\.newFilename) == ["CDE-1.jpg", "CDE-2.png"])

        // Step 2: Switching active prefix back to XYZ resumes at XYZ-4 while leaving CDE-1..2 untouched.
        var ruleBackToXYZ = rule
        ruleBackToXYZ.subfolderOverrides["Album/Prints"]?.customPrefix = "XYZ"

        let planXYZ = SequencePlanner.planDirectory(
            rule: ruleBackToXYZ,
            directoryPath: "/Archive/Album/Prints",
            existingFilenames: [
                "legacy-scan.tif",
                "XYZ-1.jpg",
                "XYZ-2.jpg",
                "XYZ-3.tif",
                "CDE-1.jpg",
                "CDE-2.png",
                "late_addition.heic"
            ]
        )

        #expect(planXYZ.renames.map(\.newFilename) == ["XYZ-4.heic"])
    }

    @Test("Per-folder continuous counter continues numbering across prefix changes (XYZ-1..3 -> CDE-4)")
    func perFolderContinuousCounterAcrossBatches() {
        let override = SubfolderOverride(
            relativePath: "BatchFolder",
            customPrefix: "CDE",
            counterScopeOverride: .perFolder,
            knownPrefixes: ["XYZ", "CDE"]
        )
        let rule = FolderRule(
            folderPath: "/Archive",
            targetMode: .subfolders,
            subfolderOverrides: ["BatchFolder": override]
        )

        let plan = SequencePlanner.planDirectory(
            rule: rule,
            directoryPath: "/Archive/BatchFolder",
            existingFilenames: [
                "XYZ-1.jpg",
                "XYZ-2.jpg",
                "XYZ-3.jpg",
                "fresh.jpg"
            ]
        )

        #expect(plan.renames.map(\.newFilename) == ["CDE-4.jpg"])
    }

    @Test("Zero padding, custom separator, and lowercase extension options format accurately")
    func formattingOptions() {
        let rule = FolderRule(
            folderPath: "/DirectLot",
            targetMode: .directFolder,
            customPrefix: "LOT",
            separator: "_",
            zeroPadDigits: 3,
            lowercaseExtension: true
        )

        let plan = SequencePlanner.planDirectory(
            rule: rule,
            directoryPath: "/DirectLot",
            existingFilenames: ["LOT_001.jpg", "RAW_99.JPG"]
        )

        #expect(plan.renames.map(\.newFilename) == ["LOT_002.jpg"])
    }

    @Test("FileSystemRenamer executes renames atomically on disk and RuleStore round-trips JSON")
    func diskExecutionAndPersistenceRoundTrip() throws {
        let tempRoot = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoTests-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempRoot) }

        let subDir = tempRoot.appendingPathComponent("CDE", isDirectory: true)
        try FileManager.default.createDirectory(at: subDir, withIntermediateDirectories: true)

        try Data("one".utf8).write(to: subDir.appendingPathComponent("CDE-1.jpg"))
        try Data("two".utf8).write(to: subDir.appendingPathComponent("IMG_500.png"))

        let fixedNow = Date(timeIntervalSince1970: 1_797_379_200.125)
        let rule = FolderRule(folderPath: tempRoot.path, targetMode: .subfolders, createdAt: fixedNow)
        let existing = FileSystemRenamer.listDirectRegularFilenames(in: subDir.path)
        let plan = SequencePlanner.planDirectory(rule: rule, directoryPath: subDir.path, existingFilenames: existing)

        let result = FileSystemRenamer.execute(plan.renames, now: fixedNow)
        #expect(result.failures.isEmpty)
        #expect(result.completed.count == 1)
        #expect(result.completed.first?.newFilename == "CDE-2.png")
        #expect(FileManager.default.fileExists(atPath: subDir.appendingPathComponent("CDE-2.png").path))

        let storeURL = tempRoot.appendingPathComponent("state.json")
        let store = RuleStore(fileURL: storeURL)
        let saved = PersistedAppState(isGloballyPaused: false, uiLanguage: "fr", rules: [rule], recentActivity: result.completed)
        try store.save(saved)
        let loaded = store.load()
        #expect(loaded == saved)
    }
}
