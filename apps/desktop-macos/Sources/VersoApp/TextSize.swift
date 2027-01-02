import AppKit
import Observation
import SwiftUI
import VersoSystem

/// The size of the texts that the person chose. macOS has no setting of its own for the apps.
@MainActor
@Observable
final class TextSize {
    static let shared = TextSize()

    private(set) var scale = WatchedFolders.TextScale.normal

    var factor: Double { scale == .large ? 1.25 : 1 }

    /// True when the texts have another size than before.
    func follow(_ scale: WatchedFolders.TextScale) -> Bool {
        guard scale != self.scale else { return false }
        self.scale = scale
        return true
    }

    /// For the views of AppKit. They ask again when the size changes.
    func font(_ style: NSFont.TextStyle) -> NSFont {
        let font = NSFont.preferredFont(forTextStyle: style)
        return scale == .normal ? font : NSFontManager.shared.convert(font, toSize: (font.pointSize * factor).rounded())
    }
}

extension EnvironmentValues {
    @Entry fileprivate var isTextLarge = false
}

extension View {
    /// Gives the chosen size to every text, field and button of a window, a page or a sheet.
    func readable() -> some View { modifier(ReadableTexts()) }

    /// A text style of macOS, in the chosen size.
    func textStyle(_ style: NSFont.TextStyle) -> some View { modifier(StyledText(style: style)) }
}

private struct ReadableTexts: ViewModifier {
    private let size = TextSize.shared

    func body(content: Content) -> some View {
        let isLarge = size.scale == .large
        content
            .environment(\.isTextLarge, isLarge)
            .environment(\.font, isLarge ? Font(size.font(.body)) : nil)
            .controlSize(isLarge ? .large : .regular)
    }
}

private struct StyledText: ViewModifier {
    let style: NSFont.TextStyle
    /// Read to draw the text again when the size changes.
    @Environment(\.isTextLarge) private var isLarge

    func body(content: Content) -> some View {
        content.font(Font(TextSize.shared.font(style)))
    }
}
