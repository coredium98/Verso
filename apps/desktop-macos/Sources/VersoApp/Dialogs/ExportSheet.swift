import SwiftUI
import VersoMetadata

/// Makes copies of some photos, in a folder that the person chooses.
struct ExportSheet: View {
    private static let sizes = [0, 3840, 2048]

    let paths: [String]
    /// Why some of the chosen files are not copied.
    var leftOut: String?
    let exports: ExportController
    let text: AppText
    /// The second value is true when the person stopped it.
    let done: (PhotoExportResult, Bool) -> Void
    let close: () -> Void
    /// The choices of the last time. `0` keeps the size of the photo.
    @AppStorage("ExportFormat") private var format = PhotoExportOptions.Format.jpeg
    @AppStorage("ExportLongestSide") private var longestSide = 0
    @AppStorage("ExportDatesFiles") private var datesFiles = true
    @State private var doneCount: Int?
    @State private var work: Task<Void, Never>?

    var body: some View {
        VStack(spacing: 0) {
            Form {
                Section {
                    Picker(text.format, selection: $format) {
                        ForEach(PhotoExportOptions.Format.allCases, id: \.self) { Text(text.title($0)).inMenu() }
                    }
                    Picker(text.largestSize, selection: $longestSide) {
                        ForEach(Self.sizes, id: \.self) { Text(text.exportSize($0 == 0 ? nil : $0)).inMenu() }
                    }
                    .disabled(format == .original)
                    Toggle(isOn: $datesFiles) {
                        Text(text.dateFiles)
                        Text(text.dateFilesNote)
                    }
                } header: {
                    SheetTitle(title: text.exportTitle(paths.count), note: [leftOut, text.exportNote].compactMap { $0 }.joined(separator: " "))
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
            let size = format == .original || longestSide == 0 ? nil : longestSide
            let options = PhotoExportOptions(format: format, longestSide: size, datesFiles: datesFiles)
            work = Task {
                let result = await exports.exportPhotos(paths, to: folder, options: options) { count in
                    Task { @MainActor in doneCount = max(doneCount ?? 0, count) }
                }
                close()
                done(result, Task.isCancelled)
            }
        }
    }
}
