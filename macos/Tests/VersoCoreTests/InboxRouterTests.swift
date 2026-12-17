import Testing
@testable import VersoCore

@Suite("InboxRouter")
struct InboxRouterTests {
    @Test("Auto-routes exact case/space-insensitive subfolder matches and leaves unmatched files for triage")
    func extractsImageyeKeywordAndAutoRoutesExactMatch() {
        let files = [
            "imageye___-_benjibachman.jpg",
            "imageye___-_benjibachman (1).jpg",
            "imageye___-_newcreator.png",
        ]

        let plan = InboxRouter.planRootInbox(
            rootFilenames: files,
            existingSubfolders: ["Benji Bachman", "OtherFolder"],
            savedRoutes: [:]
        )

        // Exact match ("benjibachman" == "Benji Bachman") routes automatically without manual confirmation.
        #expect(plan.autoRoutes.count == 2)
        #expect(plan.autoRoutes.allSatisfy { $0.targetRelativeSubfolder == "Benji Bachman" })

        // Unmatched keyword stays in pendingGroups for triage / new folder creation.
        #expect(plan.pendingGroups.count == 1)
        let creator = plan.pendingGroups[0]
        #expect(creator.normalizedKeyword == "newcreator")
        #expect(creator.filenames == ["imageye___-_newcreator.png"])
        #expect(creator.suggestedExistingSubfolder == nil)
        #expect(creator.suggestedNewFolderName == "Newcreator")
    }

    @Test("Automatically routes files whose keyword has a saved route even when folder name differs")
    func autoRoutesConfirmedKeyword() {
        let files = [
            "imageye___-_aliasname.jpg",
            "imageye___-_aliasname (1).png",
        ]

        let plan = InboxRouter.planRootInbox(
            rootFilenames: files,
            existingSubfolders: ["BenjiBachman"],
            savedRoutes: ["aliasname": "BenjiBachman"]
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
        #expect(plan.autoRoutes.map(\.targetRelativeSubfolder) == ["Alice", "Bob"])
        #expect(plan.pendingGroups.isEmpty)
    }

    @Test("Matches unique existing subfolder generically from unknown downloader prefixes without hardcoding")
    func matchesGenericUnknownPrefixWithoutHardcoding() {
        let files = [
            "unknownsite_dl_99_benjibachman (1).jpg",
            "anothertool-benjibachman.png",
        ]

        let plan = InboxRouter.planRootInbox(
            rootFilenames: files,
            existingSubfolders: ["Benjibachman", "Travel2005"],
            savedRoutes: [:]
        )

        #expect(plan.autoRoutes.count == 2)
        #expect(plan.autoRoutes.allSatisfy { $0.targetRelativeSubfolder == "Benjibachman" })
        #expect(plan.pendingGroups.isEmpty)
    }
}
