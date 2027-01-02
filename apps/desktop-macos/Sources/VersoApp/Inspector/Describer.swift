import Foundation
import Observation
import SwiftUI
import VersoSystem

/// The model that describes photos. The person downloads it, and can give its space back.
struct DescriberStatus: Decodable, Equatable, Sendable {
    let isAvailable: Bool
    let isInstalled: Bool
    let isDownloading: Bool
    let sizeBytes: Int64
    let downloadedBytes: Int64
    /// Why the last download ended too early, written by the core.
    let problem: String?
}

/// What Verso proposes about a photo. Nothing when it is not sure enough.
struct DescribedPhoto: Decodable, Equatable, Sendable {
    let caption: String?
    /// The caption that the photo already has, with the description after it.
    let completedCaption: String?
}

/// Follows the model that describes photos, for the inspector and for the settings.
@MainActor
@Observable
final class Describer {
    private(set) var status: DescriberStatus?
    var problem: String?

    @ObservationIgnored private let folders: WatchedFolders
    @ObservationIgnored private var isFollowing = false

    init(folders: WatchedFolders) {
        self.folders = folders
    }

    func read() async { await ask("getDescriberStatus") }

    func download() async {
        await ask("downloadDescriber")
        await follow()
    }

    func stopDownload() async { await ask("stopDescriberDownload") }
    func remove() async { await ask("removeDescriber") }

    /// The Mac stays awake until the download ends.
    private func follow() async {
        guard !isFollowing, status?.isDownloading == true else { return }
        isFollowing = true
        defer { isFollowing = false }
        let activity = ProcessInfo.processInfo.beginActivity(options: .userInitiated, reason: "Download")
        defer { ProcessInfo.processInfo.endActivity(activity) }
        while status?.isDownloading == true {
            try? await Task.sleep(for: .milliseconds(400))
            await read()
        }
    }

    private func ask(_ command: String) async {
        do {
            status = try await folders.ask(command, [String: String]())
            problem = status?.problem
        } catch {
            problem = error.localizedDescription
        }
    }
}

/// How far the download is. The same in the inspector and in the settings.
struct DescriberDownload: View {
    let describer: Describer
    let status: DescriberStatus
    let text: AppText

    var body: some View {
        LabeledContent {
            Button(text.stop) { Task { await describer.stopDownload() } }
        } label: {
            ProgressView(value: Double(status.downloadedBytes), total: Double(max(status.sizeBytes, 1)))
                .accessibilityLabel(text.photoDescriptions)
            Text(text.downloadProgress(status.downloadedBytes, of: status.sizeBytes))
                .textStyle(.callout)
                .foregroundStyle(.secondary)
                .monospacedDigit()
        }
    }
}

/// Where the model is downloaded, and removed.
struct DescriberSettings: View {
    let describer: Describer
    let text: AppText

    var body: some View {
        if let status = describer.status, status.isAvailable {
            Section {
                LabeledContent {
                    if status.isInstalled {
                        Button(text.removeModel) { Task { await describer.remove() } }
                    } else if !status.isDownloading {
                        Button(status.downloadedBytes > 0 ? text.continueDownload : text.download) {
                            Task { await describer.download() }
                        }
                    }
                } label: {
                    Text(text.photoDescriptions)
                    Text(text.photoDescriptionsNote(status.sizeBytes))
                }
                if status.isDownloading {
                    DescriberDownload(describer: describer, status: status, text: text)
                } else if !status.isInstalled, status.downloadedBytes > 0 {
                    LabeledContent {
                        Button(text.removeModel) { Task { await describer.remove() } }
                    } label: {
                        Text(text.downloadProgress(status.downloadedBytes, of: status.sizeBytes)).monospacedDigit()
                    }
                }
                if let problem = describer.problem {
                    Label(problem, symbol: .exclamationmarkTriangleFill).textSelection(.enabled)
                }
            }
        }
    }
}

/// Proposes a sentence about the chosen photo. The person decides what becomes of it.
struct DescriptionRow: View {
    let inspector: PhotoInspector
    let describer: Describer
    let text: AppText
    @State private var isAskingToDownload = false

    var body: some View {
        if inspector.canDescribe, let status = describer.status, status.isAvailable {
            content(status)
                .alert(text.downloadModelQuestion, isPresented: $isAskingToDownload) {
                    Button(text.download, action: downloadAndDescribe)
                    Button(text.cancel, role: .cancel) {}
                } message: {
                    Text(text.downloadModelNote(status.sizeBytes))
                }
        }
    }

    /// The person asked for a description: it comes once the model is there, if they still look at the photo.
    private func downloadAndDescribe() {
        let photo = inspector.photos.map(\.filePath)
        Task {
            await describer.download()
            guard describer.status?.isInstalled == true, inspector.photos.map(\.filePath) == photo,
                  inspector.canDescribe else { return }
            inspector.describe()
        }
    }

    @ViewBuilder private func content(_ status: DescriberStatus) -> some View {
        if status.isDownloading {
            DescriberDownload(describer: describer, status: status, text: text)
        } else {
            switch inspector.description {
            case .working:
                HStack {
                    ProgressView().controlSize(.small)
                    Text(text.describing).foregroundStyle(.secondary)
                    Spacer()
                    Button(text.stop, action: inspector.stopDescribing)
                }
            case let .found(caption, completed):
                Proposal(
                    label: text.proposedDescription, value: caption, choices: choices(caption, completed),
                    refuse: .init(title: text.dismiss, choose: inspector.stopDescribing)
                )
            case .none, .nothing:
                VStack(alignment: .leading, spacing: 6) {
                    Button(text.describePhoto, symbol: .sparkles) {
                        if status.isInstalled { inspector.describe() } else { isAskingToDownload = true }
                    }
                    if let note = inspector.description == .nothing ? text.nothingToDescribe : describer.problem {
                        Text(note).textStyle(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
    }

    private func choices(_ caption: String, _ completed: String?) -> [Proposal.Choice] {
        if inspector.typedCaption.isEmpty {
            return [.init(title: text.useCaption) { inspector.useDescription(caption) }]
        }
        let replace = Proposal.Choice(title: text.replaceCaption) { inspector.useDescription(caption) }
        guard let completed else { return [replace] }
        return [.init(title: text.addAfterCaption) { inspector.useDescription(completed) }, replace]
    }
}
