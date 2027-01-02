import SwiftUI
import VersoMetadata

/// How the second copy of the watched folders is. The core writes the notices.
struct BackupStatus: Decodable, Equatable {
    struct Progress: Decodable, Equatable {
        let isChecking: Bool
        let isRestoring: Bool
        let isStopping: Bool
        let doneCount: Int
        let totalCount: Int
        let doneBytes: Int64
        let totalBytes: Int64
        let currentFilename: String?
    }

    struct Notice: Decodable, Hashable {
        let text: String
        let files: [String]
    }

    let folder: String?
    /// No copy is kept here, and the person did not say that there is one elsewhere.
    let isMissing: Bool
    let isConnected: Bool
    let isAutomatic: Bool
    let includesCloud: Bool
    let progress: Progress?
    let completedAt: String?
    let safeCount: Int
    let notices: [Notice]
    let hasCopies: Bool
    let restored: String?

    var completionDate: Date? {
        completedAt.flatMap { try? Date($0, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }
    }
}

/// Where the backup goes, how far it is, and what it could not do.
struct BackupSettings: View {
    let model: SettingsModel
    @State private var isRestoring = false

    private var text: AppText { model.text }
    private var backup: BackupStatus? { model.backup }

    var body: some View {
        Section {
            LabeledContent {
                Button(backup?.folder == nil ? text.chooseDisk : text.changeDisk) {
                    Task { await model.chooseBackupFolder() }
                }
                .disabled(backup?.progress != nil)
            } label: {
                Text(text.backup)
                Text(text.backupNote)
                if let folder = backup?.folder {
                    Text(folder).truncationMode(.middle).lineLimit(1).help(folder)
                }
            }
            if let backup, backup.folder != nil {
                if let progress = backup.progress {
                    running(progress)
                } else {
                    waiting(backup)
                }
                if let restored = backup.restored, backup.progress == nil {
                    Label {
                        Text(restored).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                    } icon: {
                        Image(symbol: .checkmarkCircleFill).foregroundStyle(.green)
                    }
                }
                ForEach(backup.notices, id: \.self, content: notice)
                options(backup)
            }
        }
        .sheet(isPresented: $isRestoring) { RestoreSheet(model: model) }
    }

    @ViewBuilder private func running(_ progress: BackupStatus.Progress) -> some View {
        LabeledContent {
            Button(text.stop) { Task { await model.stopBackup() } }
                .disabled(progress.isStopping)
        } label: {
            if progress.totalCount == 0 {
                ProgressView().progressViewStyle(.linear)
            } else {
                // An empty file has no bytes to count.
                ProgressView(value: Double(progress.doneBytes), total: Double(max(progress.totalBytes, 1)))
            }
            Text(title(of: progress)).monospacedDigit()
            Text(progress.currentFilename ?? " ").truncationMode(.middle).lineLimit(1)
        }
    }

    private func title(of progress: BackupStatus.Progress) -> String {
        if progress.isStopping { return text.stopping }
        guard progress.totalCount > 0 else { return text.backupPreparing }
        if progress.isRestoring {
            return text.restoreProgress(done: progress.doneCount, total: progress.totalCount)
        }
        return text.backupProgress(
            isChecking: progress.isChecking, done: progress.doneCount, total: progress.totalCount
        )
    }

    @ViewBuilder private func waiting(_ backup: BackupStatus) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if !backup.isConnected {
                Label(text.backupDisconnected, symbol: .externaldriveBadgeXmark)
            }
            Text(backup.completionDate.map { text.backupDone($0, count: backup.safeCount) } ?? text.backupNever)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            HStack {
                if backup.hasCopies {
                    Menu {
                        Button(text.restoreLost) { isRestoring = true }
                        Button(text.restoreEverything) { Task { await model.restoreEverything() } }
                        Button(text.restoreSettings) { Task { await model.restoreSettings() } }
                            .help(text.restoreSettingsNote)
                    } label: {
                        Text(text.restore).inMenu()
                    }
                    .fixedSize()
                }
                Spacer()
                if backup.completedAt != nil {
                    Button(text.checkCopies) { Task { await model.startBackup(checkEverything: true) } }
                }
                Button(text.backUpNow) { Task { await model.startBackup() } }
                    .mainButton()
            }
            .disabled(!backup.isConnected)
        }
    }

    @ViewBuilder private func options(_ backup: BackupStatus) -> some View {
        Toggle(isOn: Binding { backup.isAutomatic } set: { isAutomatic in
            Task { await model.setBackupOptions(isAutomatic: isAutomatic, includesCloud: backup.includesCloud) }
        }) {
            Text(text.backupAutomatic)
            Text(text.backupAutomaticNote)
        }
        Toggle(isOn: Binding { backup.includesCloud } set: { includesCloud in
            Task { await model.setBackupOptions(isAutomatic: backup.isAutomatic, includesCloud: includesCloud) }
        }) {
            Text(text.backupCloud)
            Text(text.backupCloudNote)
        }
    }

    @ViewBuilder private func notice(_ notice: BackupStatus.Notice) -> some View {
        let title = Label {
            Text(notice.text).fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(symbol: .exclamationmarkTriangleFill).foregroundStyle(.yellow)
        }
        if notice.files.isEmpty {
            title
        } else {
            DisclosureGroup {
                ScrollView {
                    Text(notice.files.joined(separator: "\n"))
                        .textStyle(.callout)
                        .foregroundStyle(.secondary)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: 120)
            } label: {
                title
            }
        }
    }
}
