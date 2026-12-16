import Foundation

public enum UndoValidationResult: Sendable, Equatable {
    case ready(requiresTwoStepCaseRename: Bool)
    case sourceMissing
    case destinationConflict
    case unchanged
}

/// Pure, deterministic validation for reverting a completed rename safely on case-insensitive APFS.
public enum UndoPlanner {
    public static func validate(
        currentFilename: String,
        targetOriginalFilename: String,
        existingFilenamesInDirectory: [String]
    ) -> UndoValidationResult {
        if currentFilename == targetOriginalFilename {
            return .unchanged
        }

        let hasSource = existingFilenamesInDirectory.contains {
            $0.caseInsensitiveCompare(currentFilename) == .orderedSame
        }
        guard hasSource else {
            return .sourceMissing
        }

        if currentFilename.caseInsensitiveCompare(targetOriginalFilename) == .orderedSame {
            return .ready(requiresTwoStepCaseRename: true)
        }

        let hasDestinationConflict = existingFilenamesInDirectory.contains {
            $0.caseInsensitiveCompare(targetOriginalFilename) == .orderedSame
        }
        if hasDestinationConflict {
            return .destinationConflict
        }

        return .ready(requiresTwoStepCaseRename: false)
    }
}
