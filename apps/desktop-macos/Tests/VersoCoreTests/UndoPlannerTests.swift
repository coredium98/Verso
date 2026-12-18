import Testing
@testable import VersoCore

@Suite("UndoPlanner")
struct UndoPlannerTests {
    @Test("Allows reverting when stamped file exists and original name is free")
    func allowsCleanRevert() {
        let result = UndoPlanner.validate(
            currentFilename: "LotA-3.jpg",
            targetOriginalFilename: "IMG_0042.jpg",
            existingFilenamesInDirectory: ["LotA-1.jpg", "LotA-2.jpg", "LotA-3.jpg"]
        )
        #expect(result == .ready(requiresTwoStepCaseRename: false))
    }

    @Test("Uses two-step rename when only filename case differs on APFS")
    func handlesCaseOnlyRevert() {
        let result = UndoPlanner.validate(
            currentFilename: "LotA-1.jpg",
            targetOriginalFilename: "LotA-1.JPG",
            existingFilenamesInDirectory: ["LotA-1.jpg"]
        )
        #expect(result == .ready(requiresTwoStepCaseRename: true))
    }

    @Test("Blocks revert when original filename already exists case-insensitively")
    func blocksDestinationCollision() {
        let result = UndoPlanner.validate(
            currentFilename: "LotA-3.jpg",
            targetOriginalFilename: "IMG_0042.JPG",
            existingFilenamesInDirectory: ["LotA-3.jpg", "img_0042.jpg"]
        )
        #expect(result == .destinationConflict)
    }

    @Test("Reports source missing when stamped file was moved or deleted")
    func reportsMissingSource() {
        let result = UndoPlanner.validate(
            currentFilename: "LotA-3.jpg",
            targetOriginalFilename: "IMG_0042.jpg",
            existingFilenamesInDirectory: ["LotA-1.jpg", "LotA-2.jpg"]
        )
        #expect(result == .sourceMissing)
    }
}
