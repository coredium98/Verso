import SwiftUI
import VersoMetadata

/// Makes copies of some photos, in a folder that the person chooses.
struct ExportSheet: View {
    /// The longest sides to choose from. `nil` keeps the size of the photo.
    private static let sizes: [Int?] = [nil, 3840, 2048]

    let paths: [String]
    let exports: ExportController
    let text: AppText
    /// The second value is true when the person stopped it.
    let done: (PhotoExportResult, Bool) -> Void
    let close: () -> Void
    @State private var options = PhotoExportOptions()
    @State private var doneCount: Int?
    @State private var work: Task<Void, Never>?

    var body: some View {
        VStack(spacing: 0) {
            Form {
                Section {
                    Picker(text.format, selection: $options.format) {
                        ForEach(PhotoExportOptions.Format.allCases, id: \.self) { Text(text.title($0)) }
                    }
                    Picker(text.largestSize, selection: $options.longestSide) {
                        ForEach(Self.sizes, id: \.self) { Text(text.exportSize($0)) }
                    }
                    .disabled(options.format == .original)
                    Toggle(isOn: $options.datesFiles) {
                        Text(text.dateFiles)
                        Text(text.dateFilesNote)
                    }
                } header: {
                    SheetTitle(title: text.exportTitle(paths.count), note: text.exportNote)
                }
            }
            .formStyle(.grouped)
            .disabled(doneCount != nil)
            HStack {
                if let doneCount {
                    ProgressView(value: Double(doneCount), total: Double(paths.count)) {
                        Text(text.exporting(doneCount, of: paths.count)).monospacedDigit()
                    }
                }
                Spacer()
                Button(doneCount == nil ? text.cancel : text.stop, role: .cancel) {
                    if let work { work.cancel() } else { close() }
                }
                .keyboardShortcut(.cancelAction)
                Button(text.exportCopies, action: start)
                    .keyboardShortcut(.defaultAction)
                    .disabled(doneCount != nil)
            }
            .padding([.horizontal, .bottom])
        }
        .frame(width: 460)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func start() {
        Task {
            guard let folder = await exports.chooseExportFolder() else { return }
            doneCount = 0
            var options = options
            if options.format == .original { options.longestSide = nil }
            work = Task { [options] in
                let result = await exports.exportPhotos(paths, to: folder, options: options) { count in
                    Task { @MainActor in doneCount = max(doneCount ?? 0, count) }
                }
                close()
                done(result, Task.isCancelled)
            }
        }
    }
}
