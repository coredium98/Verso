import Observation
import SwiftUI

/// What a person does with the series of names of one subfolder.
@MainActor
@Observable
final class SeriesModel {
    struct Request: Encodable, Equatable, Sendable {
        enum Mode: String, Encodable, Sendable {
            case rename
            case combine
        }

        let ruleID: String
        let relativeSubfolderPath: String
        let mode: Mode
        var sourcePrefix: String?
        var sourceSeparator: String?
        let targetPrefix: String
    }

    struct Preview: Decodable, Equatable, Sendable {
        let totalFiles: Int
        let samples: [FolderTidy.Renamed]
    }

    let ruleID: String
    let subfolder: NamingRules.Subfolder
    /// `nil`: all of them together.
    var source: NamingRules.Series? {
        didSet { name = (source ?? subfolder.detectedSeries.first)?.prefix ?? subfolder.folderName }
    }
    var name: String
    private(set) var preview: Preview?
    private(set) var isRunning = false
    private(set) var problem: String?

    @ObservationIgnored private let daemon: DaemonController
    private var previewed: Request?

    init(subfolder: NamingRules.Subfolder, ruleID: String, daemon: DaemonController) {
        self.subfolder = subfolder
        self.ruleID = ruleID
        self.daemon = daemon
        name = subfolder.detectedSeries.first?.prefix ?? subfolder.folderName
    }

    var request: Request? {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return nil }
        return Request(
            ruleID: ruleID, relativeSubfolderPath: subfolder.relativePath, mode: source == nil ? .combine : .rename,
            sourcePrefix: source?.prefix, sourceSeparator: source?.separator, targetPrefix: name
        )
    }

    /// The examples are the ones of what is typed now.
    var canRun: Bool { previewed == request && preview.map { $0.totalFiles > 0 } == true }

    func look() async {
        guard let request else { return preview = nil }
        // A person who types does not need an answer for each letter.
        try? await Task.sleep(for: .milliseconds(200))
        guard !Task.isCancelled else { return }
        let found: Preview? = try? await daemon.folders.ask("previewSeriesAction", request)
        guard !Task.isCancelled else { return }
        (preview, previewed) = (found, request)
    }

    /// Returns how many files have a new name, or nothing when it failed.
    func run() async -> Int? {
        guard canRun, let request, let count = preview?.totalFiles else { return nil }
        isRunning = true
        defer { isRunning = false }
        do {
            try await daemon.change("executeSeriesAction", request)
            return count
        } catch {
            problem = error.localizedDescription
            return nil
        }
    }
}

/// Renames one series of a subfolder, or makes only one of them all.
struct SeriesSheet: View {
    @Bindable var model: SeriesModel
    let text: AppText
    let done: (Int) -> Void
    let close: () -> Void

    var body: some View {
        SheetFrame(
            width: 500, confirm: model.source == nil ? text.combine : text.rename, canConfirm: model.canRun,
            busy: model.isRunning ? text.renamingFiles : nil, text: text,
            action: {
                Task {
                    guard let count = await model.run() else { return }
                    close()
                    done(count)
                }
            },
            close: close
        ) {
            Form {
                Section {
                    Picker(text.seriesToChange, selection: $model.source) {
                        Text(text.allSeries).tag(NamingRules.Series?.none)
                        ForEach(model.subfolder.detectedSeries, id: \.self) { series in
                            Text(text.describe(series)).tag(NamingRules.Series?.some(series))
                        }
                    }
                    .pickerStyle(.radioGroup)
                } header: {
                    SheetTitle(title: text.seriesTitle(model.subfolder.relativePath), note: text.seriesNote)
                }
                Section {
                    TextField(text.newName, text: $model.name)
                    if let preview = model.preview {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(text.filesToRename(preview.totalFiles)).foregroundStyle(.secondary)
                            NameChanges(
                                changes: preview.samples.prefix(3).map {
                                    .init(before: $0.originalFilename, after: $0.newFilename)
                                },
                                text: text
                            )
                        }
                    }
                    if let problem = model.problem { SheetProblem(message: problem) }
                }
            }
            .formStyle(.grouped)
        }
        .task(id: model.request) { await model.look() }
    }
}
