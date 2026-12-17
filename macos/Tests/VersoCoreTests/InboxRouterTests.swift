import Testing
@testable import VersoCore

@Suite("InboxRouter")
struct InboxRouterTests {
    @Test("Extracts clean keyword from Imageye downloads and groups duplicates together")
    func extractsImageyeKeywordAndGroups() {
        let files = [
            "imageye___-_benjibachman.jpg",
            "imageye___-_benjibachman (1).jpg",
            "imageye___-_newcreator.png",
        ]

        let plan = InboxRouter.planRootInbox(
            rootFilenames: files,
            existingSubfolders: ["BenjiBachman", "OtherFolder"],
            savedRoutes: [:]
        )

        #expect(plan.autoRoutes.isEmpty)
        #expect(plan.pendingGroups.count == 2)

        let benji = plan.pendingGroups[0]
        #expect(benji.normalizedKeyword == "benjibachman")
        #expect(benji.filenames.count == 2)
        #expect(benji.suggestedExistingSubfolder == "BenjiBachman")

        let creator = plan.pendingGroups[1]
        #expect(creator.normalizedKeyword == "newcreator")
        #expect(creator.filenames == ["imageye___-_newcreator.png"])
        #expect(creator.suggestedExistingSubfolder == nil)
        #expect(creator.suggestedNewFolderName == "Newcreator")
    }

    @Test("Automatically routes files whose keyword has a saved route")
    func autoRoutesConfirmedKeyword() {
        let files = [
            "imageye___-_benjibachman.jpg",
            "imageye___-_benjibachman (1).png",
        ]

        let plan = InboxRouter.planRootInbox(
            rootFilenames: files,
            existingSubfolders: ["BenjiBachman"],
            savedRoutes: ["benjibachman": "BenjiBachman"]
        )

        #expect(plan.pendingGroups.isEmpty)
        #expect(plan.autoRoutes.count == 2)
        #expect(plan.autoRoutes[0].targetRelativeSubfolder == "BenjiBachman")
        #expect(plan.autoRoutes[1].targetRelativeSubfolder == "BenjiBachman")
    }

    @Test("Detects unknown shared downloader prefix and strips user-confirmed custom prefixes")
    func detectsAndAppliesCustomNoisePrefix() {
        let files = [
            "savefrom__alice (1).jpg",
            "savefrom__bob.png",
        ]

        let suggested = InboxRouter.detectSuggestedNoisePrefix(rootFilenames: files)
        #expect(suggested == "savefrom__")

        let plan = InboxRouter.planRootInbox(
            rootFilenames: files,
            existingSubfolders: ["Alice", "Bob"],
            savedRoutes: [:],
            customNoisePrefixes: ["savefrom__"]
        )
        #expect(plan.pendingGroups.map(\.suggestedExistingSubfolder) == ["Alice", "Bob"])
    }
}
