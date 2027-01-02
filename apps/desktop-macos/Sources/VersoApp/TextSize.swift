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

    /// The one button of a page that most people click.
    func mainButton() -> some View { buttonStyle(ReadableButton(isMain: true)) }
}

extension Text {
    /// For the title of a menu and its choices: macOS gives them its own size otherwise.
    @MainActor func inMenu() -> Text { font(Font(TextSize.shared.font(.body))) }
}

/// The title of a part of a form or of a list, as bold as macOS draws it, in the chosen size.
struct SectionTitle: View {
    private let title: String
    @Environment(\.isTextLarge) private var isLarge

    nonisolated init(_ title: String) { self.title = title }

    var body: some View {
        Text(title).font(isLarge ? Font(TextSize.shared.font(.headline)) : nil)
    }
}

extension Section where Parent == SectionTitle, Content: View, Footer == EmptyView {
    init(title: String, @ViewBuilder content: () -> Content) {
        self.init(content: content) { SectionTitle(title) }
    }
}

/// The button that macOS chooses for its place, with a title in the chosen size. A button with a
/// border ignores the font of its page.
private struct ReadableButton: PrimitiveButtonStyle {
    var isMain = false
    @Environment(\.isTextLarge) private var isLarge
    @Environment(\.controlSize) private var controlSize

    func makeBody(configuration: Configuration) -> some View {
        let button = Button(role: configuration.role, action: configuration.trigger) {
            configuration.label.transformEnvironment(\.font) { font in
                guard isLarge else { return }
                font = Font(TextSize.shared.font(controlSize == .small ? .subheadline : .body))
            }
        }
        if isMain { button.buttonStyle(.borderedProminent) } else { button.buttonStyle(.automatic) }
    }
}

private struct ReadableTexts: ViewModifier {
    private let size = TextSize.shared

    func body(content: Content) -> some View {
        let isLarge = size.scale == .large
        content
            .environment(\.isTextLarge, isLarge)
            .environment(\.font, isLarge ? Font(size.font(.body)) : nil)
            .controlSize(isLarge ? .large : .regular)
            .buttonStyle(ReadableButton())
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
