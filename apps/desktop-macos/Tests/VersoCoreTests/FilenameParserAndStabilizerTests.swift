import Foundation
import Testing
@testable import VersoCore
@testable import VersoSystem

@Suite("FilenameParser & FileWriteStabilizer Edge Cases")
struct FilenameParserAndStabilizerTests {
    @Test("FilenameParser handles APFS case-insensitivity, longest-prefix disambiguation, and rejects invalid tails")
    func parserEdgeCases() {
        let lowerMatch = FilenameParser.parse(filename: "abc-012.JPG", prefix: "ABC", separator: "-")
        #expect(lowerMatch == ParsedSequenceFilename(matchedPrefix: "ABC", sequenceNumber: 12, fileExtension: "JPG"))

        let disambiguated = FilenameParser.parseMatchingAny(
            filename: "Lot-A-7.tif",
            prefixes: ["Lot", "Lot-A"],
            separator: "-"
        )
        #expect(disambiguated?.matchedPrefix == "Lot-A")
        #expect(disambiguated?.sequenceNumber == 7)

        #expect(FilenameParser.parse(filename: "ABC-0.jpg", prefix: "ABC", separator: "-") == nil)
        #expect(FilenameParser.parse(filename: "ABC--2.jpg", prefix: "ABC", separator: "-") == nil)
        #expect(FilenameParser.parse(filename: "ABC-2b.jpg", prefix: "ABC", separator: "-") == nil)
    }

    @Test("FileWriteStabilizer distinguishes completed files from actively growing files")
    func writeStabilizerPartitionsActiveWrites() async throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoStabilizer-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let stableURL = tempDir.appendingPathComponent("ready.jpg")
        let growingURL = tempDir.appendingPathComponent("copying.mov")
        try Data("complete-image-bytes".utf8).write(to: stableURL)
        try Data("chunk-0".utf8).write(to: growingURL)

        final class StopFlag: @unchecked Sendable {
            private let lock = NSLock()
            private var value = false
            private var doneContinuation: CheckedContinuation<Void, Never>?
            private var isFinished = false

            func stop() {
                lock.lock()
                value = true
                lock.unlock()
            }

            var isStopped: Bool {
                lock.lock()
                defer { lock.unlock() }
                return value
            }

            func markFinished() {
                lock.lock()
                isFinished = true
                let cont = doneContinuation
                doneContinuation = nil
                lock.unlock()
                cont?.resume()
            }

            func waitUntilFinished() async {
                await withCheckedContinuation { (cont: CheckedContinuation<Void, Never>) in
                    lock.lock()
                    if isFinished {
                        lock.unlock()
                        cont.resume()
                    } else {
                        doneContinuation = cont
                        lock.unlock()
                    }
                }
            }
        }
        let stopFlag = StopFlag()

        await withCheckedContinuation { (startedCont: CheckedContinuation<Void, Never>) in
            DispatchQueue.global(qos: .userInteractive).async {
                startedCont.resume()
                var idx = 1
                while !stopFlag.isStopped && idx <= 80 {
                    Thread.sleep(forTimeInterval: 0.025)
                    if let handle = try? FileHandle(forWritingTo: growingURL) {
                        _ = try? handle.seekToEnd()
                        try? handle.write(contentsOf: Data("-chunk-\(idx)".utf8))
                        try? handle.close()
                    }
                    idx += 1
                }
                stopFlag.markFinished()
            }
        }

        let (stable, pending) = await FileWriteStabilizer.partitionStableFiles(
            directoryPath: tempDir.path,
            candidateFilenames: ["ready.jpg", "copying.mov"],
            windowMilliseconds: 260
        )
        stopFlag.stop()
        await stopFlag.waitUntilFinished()

        #expect(stable == ["ready.jpg"])
        #expect(pending == ["copying.mov"])
    }

    @Test("FilenameSanitizer strips path traversal/separators and blocks restricted system roots")
    func sanitizerSecurityChecks() {
        #expect(FilenameSanitizer.sanitizePrefix("Lot/2026:A") == "Lot2026A")
        #expect(FilenameSanitizer.sanitizePrefix("../..hidden") == "hidden")
        #expect(FilenameSanitizer.sanitizeSeparator("/") == "-")
        #expect(FilenameSanitizer.isRestrictedRootPath("/") == true)
        #expect(FilenameSanitizer.isRestrictedRootPath(NSHomeDirectory()) == true)
        #expect(FilenameSanitizer.isRestrictedRootPath("/tmp/VersoSampleAlbum") == false)
    }

    @Test("PatternDetector infers existing folder prefix, separator, zero-padding, and ignores camera IMG_ prefixes")
    func patternDetectorInfersExistingPatterns() {
        let existingSeries = (1...14).map { String(format: "LotE_%02d.jpg", $0) }
        let detected = PatternDetector.detect(filenames: existingSeries, folderName: "Album")

        #expect(detected != nil)
        #expect(detected?.prefix == "LotE")
        #expect(detected?.separator == "_")
        #expect(detected?.zeroPadDigits == 2)
        #expect(detected?.highestNumber == 14)

        // SequencePlanner automatically continues from LotE_15 without manual configuration.
        let rule = FolderRule(folderPath: "/Archive", targetMode: .subfolders)
        let plan = SequencePlanner.planDirectory(
            rule: rule,
            directoryPath: "/Archive/Album",
            existingFilenames: existingSeries + ["IMG_9999.HEIC"]
        )
        #expect(plan.activePrefix == "LotE")
        #expect(plan.renames.map(\.newFilename) == ["LotE_15.HEIC"])

        // Raw camera files (IMG_4001..IMG_4015) are NOT mistaken for a user catalog prefix.
        let rawCameraFiles = (4001...4015).map { "IMG_\($0).HEIC" }
        #expect(PatternDetector.detect(filenames: rawCameraFiles, folderName: "Album") == nil)

        // Filenames with accidental leading whitespace still continue numbering cleanly without restarting at 1.
        let spacedFiles = (1...18).map { " Sample-\($0).jpg" }
        let spacedPlan = SequencePlanner.planDirectory(
            rule: rule,
            directoryPath: "/Archive/Sample",
            existingFilenames: spacedFiles + ["new_photo.png"]
        )
        #expect(spacedPlan.activePrefix == "Sample")
        #expect(spacedPlan.renames.map(\.newFilename) == ["Sample-19.png"])
    }

    @Test("WhitespaceCleaner trims leading, trailing, and repeated inner spaces while preventing collisions")
    func whitespaceCleanerSafety() {
        #expect(WhitespaceCleaner.cleanFilename(" Album-1.jpg") == "Album-1.jpg")
        #expect(WhitespaceCleaner.cleanFilename("Album-2 .png") == "Album-2.png")
        #expect(WhitespaceCleaner.cleanFilename("  Summer   Trip  - 3 .heic") == "Summer Trip - 3.heic")
        #expect(WhitespaceCleaner.cleanFilename(".DS_Store") == ".DS_Store")

        let plan = WhitespaceCleaner.planDirectoryCleanup(
            directoryPath: "/Archive/Sample",
            filenames: [
                " Sample-1.jpg",
                "Sample-1.jpg", // Existing collision must be skipped safely!
                " Sample-2.jpg",
                "Sample-3 .png"
            ]
        )
        #expect(plan.count == 2)
        #expect(plan[0].originalFilename == " Sample-2.jpg")
        #expect(plan[0].cleanedFilename == "Sample-2.jpg")
        #expect(plan[0].kinds == [.leading])
        #expect(plan[1].originalFilename == "Sample-3 .png")
        #expect(plan[1].cleanedFilename == "Sample-3.png")
        #expect(plan[1].kinds == [.trailing])

        let leadingOnly = WhitespaceCleaner.analyze(" Sample  Name .jpg", allowedKinds: [.leading])
        #expect(leadingOnly.cleanedFilename == "Sample  Name .jpg")
        #expect(leadingOnly.detectedKinds == [.leading])

        let combined = WhitespaceCleaner.analyze(" Sample  Name .jpg")
        #expect(combined.cleanedFilename == "Sample Name.jpg")
        #expect(combined.detectedKinds == [.leading, .trailing, .doubleSpaces])
    }
}
