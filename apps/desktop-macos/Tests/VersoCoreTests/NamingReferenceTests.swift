import Foundation
import Testing
@testable import VersoCore

/// The same cases are checked by the shared Rust core, so both apps name files the same way.
/// `VERSO_RECORD=1 swift test --filter NamingReference` writes the answers of this code again.
@Suite("Naming reference shared with the Rust core")
struct NamingReferenceTests {
    typealias Object = [String: Any]

    private static let file = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("shared/fixtures/naming-reference.json")

    @Test("Gives the recorded answer to every case")
    func givesTheRecordedAnswers() throws {
        let data = try Data(contentsOf: Self.file)
        let cases = try #require(JSONSerialization.jsonObject(with: data) as? [Object])
        #expect(cases.count > 100)
        let answered = try cases.map { item -> Object in
            let kind = try #require(item["kind"] as? String)
            let input = try #require(item["input"] as? Object)
            let answer = try Self.answer(kind, input)
            if ProcessInfo.processInfo.environment["VERSO_RECORD"] == nil {
                let expected = try #require(item["expected"] as? NSObject)
                #expect(expected == answer as? NSObject, "\(kind) \(input)")
            }
            return ["kind": kind, "input": input, "expected": answer]
        }
        if ProcessInfo.processInfo.environment["VERSO_RECORD"] != nil {
            let lines = try answered.map { item in
                let options: JSONSerialization.WritingOptions = [.sortedKeys, .withoutEscapingSlashes]
                return String(decoding: try JSONSerialization.data(withJSONObject: item, options: options), as: UTF8.self)
            }
            try "[\n\(lines.joined(separator: ",\n"))\n]\n".write(to: Self.file, atomically: true, encoding: .utf8)
        }
    }

    private static func answer(_ kind: String, _ input: Object) throws -> Any {
        let names = input["names"] as? [String] ?? []
        let text = { (key: String) in input[key] as? String ?? "" }
        let filter = MediaFilterMode(rawValue: text("mediaFilter")) ?? .photosAndVideos
        let digits = input["zeroPadDigits"] as? Int ?? 1
        let lowercase = input["lowercaseExtension"] as? Bool ?? false
        let noise = input["ignoredPrefixes"] as? [String] ?? []

        switch kind {
        case "order":
            return names.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        case "classify":
            return names.map { name in
                MediaKind.isHiddenOrTemporary(filename: name) ? "hidden" : MediaKind.classify(filename: name).rawValue
            }
        case "cleanPrefix":
            return names.map(FilenameSanitizer.sanitizePrefix)
        case "cleanSeparator":
            return names.map(FilenameSanitizer.sanitizeSeparator)
        case "parse":
            let prefixes = input["prefixes"] as? [String] ?? []
            return names.map {
                FilenameParser.parseMatchingAny(filename: $0, prefixes: prefixes, separator: text("separator"))?.sequenceNumber ?? 0
            }
        case "detect":
            let found = PatternDetector.detect(filenames: names, folderName: text("folderName"), mediaFilter: filter)
            return (found?.detectedSeries ?? []).map { series in
                [
                    "prefix": series.prefix, "separator": series.separator,
                    "zeroPadDigits": series.zeroPadDigits, "fileCount": series.fileCount,
                    "minNumber": series.minNumber, "maxNumber": series.maxNumber,
                ] as Object
            }
        case "number":
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            let ruleData = try JSONSerialization.data(withJSONObject: input["rule"] ?? Object())
            let plan = SequencePlanner.planDirectory(
                rule: try decoder.decode(FolderRule.self, from: ruleData),
                directoryPath: text("directory"),
                existingFilenames: names,
                includeBaseline: input["includeBaseline"] as? Bool ?? false
            )
            return pairs(plan.renames.map { ($0.originalFilename, $0.newFilename) })
        case "renameSeries":
            return pairs(SeriesOrganizer.planRenameSeries(
                directoryPath: "/a", filenames: names,
                sourcePrefix: text("sourcePrefix"), sourceSeparator: text("sourceSeparator"),
                targetPrefix: text("targetPrefix"), targetSeparator: text("separator"),
                zeroPadDigits: digits, lowercaseExtension: lowercase
            ).map { ($0.originalFilename, $0.newFilename) })
        case "combineSeries":
            return pairs(SeriesOrganizer.planCombineAllSeries(
                directoryPath: "/a", filenames: names, folderName: text("folderName"), mediaFilter: filter,
                targetPrefix: text("targetPrefix"), targetSeparator: text("separator"),
                zeroPadDigits: digits, lowercaseExtension: lowercase
            ).map { ($0.originalFilename, $0.newFilename) })
        case "spaces":
            let kinds = Set((input["kinds"] as? [String] ?? []).compactMap(WhitespaceIssueKind.init(rawValue:)))
            return WhitespaceCleaner.planDirectoryCleanup(directoryPath: "/a", filenames: names, allowedKinds: kinds)
                .map { [$0.originalFilename, $0.cleanedFilename] + $0.kinds.map(\.rawValue).sorted() }
        case "folderNames":
            return names.map(CapitalizationPlanner.normalizeFolderName)
        case "capitals":
            let folder = text("folderName")
            return pairs(CapitalizationPlanner.planMatchingFiles(
                directoryPath: "/a", relativeSubfolderPath: "", folderName: folder,
                capitalizedFolderName: CapitalizationPlanner.capitalizeFirstLetter(folder), filenames: names
            ).map { ($0.originalFilename, $0.capitalizedFilename) })
        case "inbox":
            let plan = InboxRouter.planRootInbox(
                rootFilenames: names, existingSubfolders: input["subfolders"] as? [String] ?? [],
                savedRoutes: input["savedRoutes"] as? [String: String] ?? [:],
                customNoisePrefixes: noise, mediaFilter: filter
            )
            return [
                "routes": pairs(plan.autoRoutes.map { ($0.filename, $0.targetRelativeSubfolder) }),
                "groups": plan.pendingGroups.map { group in
                    [
                        "normalizedKeyword": group.normalizedKeyword, "displayKeyword": group.displayKeyword,
                        "filenames": group.filenames,
                        "suggestedExistingSubfolder": group.suggestedExistingSubfolder ?? "",
                        "suggestedNewFolderName": group.suggestedNewFolderName,
                    ] as Object
                },
            ] as Object
        case "noisePrefix":
            return InboxRouter.detectSuggestedNoisePrefix(
                rootFilenames: names, customNoisePrefixes: noise, mediaFilter: filter
            ) ?? ""
        default:
            Issue.record("Unknown kind \(kind)")
            return ""
        }
    }

    private static func pairs(_ values: [(String, String)]) -> [[String]] {
        values.map { [$0.0, $0.1] }
    }
}
