import Testing
@testable import VersoCore

@Suite("SeriesOrganizer & Multi-Series Detection")
struct SeriesOrganizerTests {
    @Test("PatternDetector lists all distinct series with counts and number ranges")
    func detectsMultipleSeries() {
        let files = [
            "LotA-1.jpg", "LotA-2.jpg", "LotA-3.jpg", "LotA-4.jpg",
            "LotB-1.jpg", "LotB-2.jpg",
            "IMG_0010.jpg"
        ]

        let detected = PatternDetector.detect(filenames: files, folderName: "Prints")
        #expect(detected != nil)
        #expect(detected?.detectedSeries.count == 2)
        #expect(detected?.detectedSeries[0].prefix == "LotA")
        #expect(detected?.detectedSeries[0].fileCount == 4)
        #expect(detected?.detectedSeries[0].minNumber == 1)
        #expect(detected?.detectedSeries[0].maxNumber == 4)
        #expect(detected?.detectedSeries[1].prefix == "LotB")
        #expect(detected?.detectedSeries[1].fileCount == 2)
        #expect(detected?.detectedSeries[1].maxNumber == 2)
    }

    @Test("Renaming a series preserves sequence numbers when target prefix is new")
    func renamesSeriesPreservingNumbers() {
        let files = ["OldLot-1.jpg", "OldLot-2.jpg", "OldLot-5.mp4"]
        let plans = SeriesOrganizer.planRenameSeries(
            directoryPath: "/tmp/test",
            filenames: files,
            sourcePrefix: "OldLot",
            sourceSeparator: "-",
            targetPrefix: "NewLot",
            targetSeparator: "-",
            zeroPadDigits: 1,
            lowercaseExtension: false
        )

        #expect(plans.map(\.newFilename) == ["NewLot-1.jpg", "NewLot-2.jpg", "NewLot-5.mp4"])
    }

    @Test("Combining all series keeps target files intact and appends other series sequentially")
    func combinesAllSeriesCleanly() {
        let files = [
            "LotA-1.jpg", "LotA-2.jpg", "LotA-3.jpg",
            "LotB-1.jpg", "LotB-2.mp4"
        ]

        let plans = SeriesOrganizer.planCombineAllSeries(
            directoryPath: "/tmp/test",
            filenames: files,
            folderName: "Prints",
            mediaFilter: .photosAndVideos,
            targetPrefix: "LotA",
            targetSeparator: "-",
            zeroPadDigits: 1,
            lowercaseExtension: false
        )

        #expect(plans.count == 2)
        #expect(plans[0].originalFilename == "LotB-1.jpg")
        #expect(plans[0].newFilename == "LotA-4.jpg")
        #expect(plans[1].originalFilename == "LotB-2.mp4")
        #expect(plans[1].newFilename == "LotA-5.mp4")
    }
}
