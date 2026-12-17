import Testing
@testable import VersoCore

@Suite("CapitalizationPlanner")
struct CapitalizationPlannerTests {
    @Test("Capitalizes only the first letter while preserving inner casing and digits")
    func capitalizesFirstLetterOnly() {
        #expect(CapitalizationPlanner.capitalizeFirstLetter("patrick") == "Patrick")
        #expect(CapitalizationPlanner.capitalizeFirstLetter("summerTrip") == "SummerTrip")
        #expect(CapitalizationPlanner.capitalizeFirstLetter("AlreadyGood") == "AlreadyGood")
        #expect(CapitalizationPlanner.capitalizeFirstLetter("2005-trip") == "2005-trip")
    }

    @Test("Orders nested subfolder capitalizations deepest-first")
    func ordersSubfoldersDeepestFirst() {
        let plans = CapitalizationPlanner.planSubfolders(
            rootPath: "/tmp/Archive",
            relativeSubfolders: ["trip", "trip/lotA", "AlreadyCap"]
        )

        #expect(plans.count == 2)
        #expect(plans[0].relativePath == "trip/lotA")
        #expect(plans[0].capitalizedFolderName == "LotA")
        #expect(plans[1].relativePath == "trip")
        #expect(plans[1].capitalizedFolderName == "Trip")
    }

    @Test("Updates matching filenames inside subfolder without touching unrelated prefixes")
    func updatesMatchingFilenames() {
        let plans = CapitalizationPlanner.planMatchingFiles(
            directoryPath: "/tmp/Archive/trip",
            relativeSubfolderPath: "trip",
            folderName: "trip",
            capitalizedFolderName: "Trip",
            filenames: ["trip-1.jpg", "trip_2.mp4", "Trip-3.jpg", "tripod-1.jpg", "IMG_001.jpg"]
        )

        #expect(Set(plans.map(\.originalFilename)) == Set(["trip-1.jpg", "trip_2.mp4"]))
        #expect(Set(plans.map(\.capitalizedFilename)) == Set(["Trip-1.jpg", "Trip_2.mp4"]))
    }

    @Test("Detects lowercase filenames even when the folder itself is already capitalized")
    func updatesLowercaseFilesInsideCapitalizedFolder() {
        let plans = CapitalizationPlanner.planMatchingFiles(
            directoryPath: "/tmp/Archive/Trip",
            relativeSubfolderPath: "Trip",
            folderName: "Trip",
            capitalizedFolderName: "Trip",
            filenames: ["trip-1.jpg", "Trip-2.jpg", "trip-3.png"]
        )

        #expect(Set(plans.map(\.originalFilename)) == Set(["trip-1.jpg", "trip-3.png"]))
        #expect(Set(plans.map(\.capitalizedFilename)) == Set(["Trip-1.jpg", "Trip-3.png"]))
    }

    @Test("Normalizes new folder names (trim spaces + capitalize) while skipping Finder untitled folders")
    func normalizesNewFolderNamesSafely() {
        #expect(CapitalizationPlanner.normalizeFolderName("  summer  2005 ") == "Summer 2005")
        #expect(CapitalizationPlanner.normalizeFolderName("untitled folder") == "untitled folder")
        #expect(CapitalizationPlanner.normalizeFolderName("dossier sans titre 2") == "dossier sans titre 2")
        #expect(CapitalizationPlanner.normalizeFolderName(".hidden") == ".hidden")
    }
}
