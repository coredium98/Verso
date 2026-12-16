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
        try Data("chunk-1".utf8).write(to: growingURL)

        let writerTask = Task {
            try? await Task.sleep(nanoseconds: 60_000_000)
            if let handle = try? FileHandle(forWritingTo: growingURL) {
                _ = try? handle.seekToEnd()
                try? handle.write(contentsOf: Data("-chunk-2-appended".utf8))
                try? handle.close()
            }
        }

        let (stable, pending) = await FileWriteStabilizer.partitionStableFiles(
            directoryPath: tempDir.path,
            candidateFilenames: ["ready.jpg", "copying.mov"],
            windowMilliseconds: 180
        )
        await writerTask.value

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
}
