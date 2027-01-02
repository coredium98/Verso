import SwiftUI
import VersoMetadata

/// Gives back its colors to a copy of an old photo.
struct RestoreColorsSheet: View {
    private struct Shown {
        let before: NSImage
        let after: NSImage
        let cast: String
    }

    let photo: MediaMetadataSummary
    let photos: PhotoController
    let text: AppText
    let done: (String) -> Void
    let close: () -> Void
    @State private var strength = ScanRestorationEngine.usualStrength
    /// How much of the photo shows its colors of today.
    @State private var split = 0.5
    @State private var shown: Shown?
    /// The strength of the picture on the screen.
    @State private var shownStrength: Double?
    @State private var isSaving = false
    @State private var problem: String?

    var body: some View {
        SheetFrame(
            width: 720, confirm: text.saveCopy, canConfirm: shownStrength == strength,
            busy: isSaving ? text.savingCopy : nil, text: text, action: save, close: close
        ) {
            VStack(alignment: .leading, spacing: 12) {
                SheetTitle(title: text.restoreColorsTitle(photo.filename), note: text.restoreColorsNote).textStyle(.headline)
                comparison.frame(height: 380).frame(maxWidth: .infinity)
                Grid(alignment: .leading, verticalSpacing: 8) {
                    GridRow {
                        Text(text.comparison)
                        Slider(value: $split, in: 0...1) { Text(text.comparison) } minimumValueLabel: {
                            Text(text.before)
                        } maximumValueLabel: { Text(text.after) }.labelsHidden()
                    }
                    GridRow {
                        Text(text.strength)
                        Slider(value: $strength, in: 0...1) { Text(text.strength) } minimumValueLabel: {
                            Text(text.none)
                        } maximumValueLabel: { Text(text.full) }.labelsHidden()
                    }
                }
                if let problem { SheetProblem(message: problem) }
            }
            .padding([.horizontal, .top], 20)
            .padding(.bottom, 12)
        }
        .task(id: strength) { await look() }
    }

    @ViewBuilder
    private var comparison: some View {
        if let shown {
            GeometryReader { place in
                let size = place.size.fitting(shown.after.size.width / max(shown.after.size.height, 1))
                ZStack(alignment: .leading) {
                    Image(nsImage: shown.after).resizable()
                    // The line follows the slider: on its right, the photo as it is today.
                    Image(nsImage: shown.before).resizable()
                        .mask(alignment: .trailing) { Rectangle().frame(width: size.width * (1 - split)) }
                    Rectangle().fill(.white).frame(width: 2)
                        .shadow(color: .black.opacity(0.6), radius: 1)
                        .offset(x: size.width * split - 1)
                }
                .overlay(alignment: .topLeading) { if split > 0.15 { mark(text.after) } }
                .overlay(alignment: .topTrailing) { if split < 0.85 { mark(text.before) } }
                .frame(width: size.width, height: size.height)
                .contentShape(.rect)
                .gesture(DragGesture(minimumDistance: 0).onChanged { mouse in
                    split = min(max(mouse.location.x / size.width, 0), 1)
                })
                .position(x: place.size.width / 2, y: place.size.height / 2)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(text.cast(shown.cast))
            }
            .overlay(alignment: .bottom) {
                Text(text.cast(shown.cast)).textStyle(.callout).padding(.horizontal, 10).padding(.vertical, 4)
                    .background(.regularMaterial, in: .capsule).padding(8).accessibilityHidden(true)
            }
        } else if problem == nil {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            Color.clear
        }
    }

    private func mark(_ title: String) -> some View {
        Text(title).textStyle(.callout).foregroundStyle(.white).padding(.horizontal, 8).padding(.vertical, 3)
            .background(.black.opacity(0.65), in: .capsule).padding(8)
    }

    private func look() async {
        let strength = strength
        // The slider gives many values in a row.
        try? await Task.sleep(for: .milliseconds(shown == nil ? 0 : 120))
        guard !Task.isCancelled else { return }
        do {
            let preview = try await photos.previewRestoration(of: photo.filePath, strength: strength)
            guard !Task.isCancelled else { return }
            shown = Shown(before: preview.before.picture, after: preview.after.picture, cast: preview.detectedCast)
            (shownStrength, problem) = (strength, nil)
        } catch {
            if !Task.isCancelled { problem = text.message(for: error) }
        }
    }

    private func save() {
        isSaving = true
        Task {
            do {
                let copy = try await photos.saveRestoredCopy(of: photo.filePath, strength: strength)
                close()
                done(copy.outputPath)
            } catch {
                problem = text.message(for: error)
                isSaving = false
            }
        }
    }
}

extension CGImage {
    fileprivate var picture: NSImage { NSImage(cgImage: self, size: NSSize(width: width, height: height)) }
}
