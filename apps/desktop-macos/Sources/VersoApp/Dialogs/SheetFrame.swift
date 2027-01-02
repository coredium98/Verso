import AppKit
import SwiftUI

/// The frame of every sheet: what it asks, then its buttons.
struct SheetFrame<Content: View>: View {
    let width: Double
    let confirm: String
    var cancel: String?
    var canConfirm = true
    /// A line separates the buttons from what goes behind them.
    var scrolls = false
    /// What is going on. Nothing else can be done in the meantime.
    var busy: String?
    let text: AppText
    let action: () -> Void
    let close: () -> Void
    @ViewBuilder let content: Content

    var body: some View {
        VStack(spacing: 0) {
            content.scrollContentBackground(.hidden).disabled(busy != nil)
            if scrolls { Divider() }
            HStack {
                if let busy {
                    ProgressView().controlSize(.small)
                    Text(busy).foregroundStyle(.secondary)
                }
                Spacer()
                Button(cancel ?? text.cancel, role: .cancel, action: close)
                    .keyboardShortcut(.cancelAction)
                    .disabled(busy != nil)
                Button(confirm, action: action)
                    .keyboardShortcut(.defaultAction)
                    .disabled(busy != nil || !canConfirm)
            }
            .padding([.horizontal, .bottom])
            .padding(.top, scrolls ? 12 : 4)
        }
        .frame(width: width)
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// What a sheet does, above its first fields.
struct SheetTitle: View {
    let title: String
    var note: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionTitle(title)
            if let note { Text(note).textStyle(.callout).fontWeight(.regular).foregroundStyle(.secondary) }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// The names of some files, before and after.
struct NameChanges: View {
    struct Change: Hashable {
        let before: String
        let after: String
    }

    let changes: [Change]
    let text: AppText

    var body: some View {
        Grid(alignment: .leadingFirstTextBaseline, verticalSpacing: 3) {
            ForEach(changes, id: \.self) { change in
                GridRow {
                    Text(change.before).foregroundStyle(.secondary).help(change.before)
                    Image(symbol: .arrowRight).imageScale(.small).foregroundStyle(.secondary)
                    Text(change.after).help(change.after)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(text.becomes(change.before, change.after))
            }
        }
        .textStyle(.callout)
        .lineLimit(1)
        .truncationMode(.middle)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// What went wrong, in the sheet that asked for it.
struct SheetProblem: View {
    let message: String

    var body: some View {
        Label(message, symbol: .exclamationmarkTriangleFill)
            .foregroundStyle(.red)
            .fixedSize(horizontal: false, vertical: true)
    }
}

extension NSAlert {
    /// Asks before something that matters. True when the person agrees.
    static func confirm(
        _ question: String, note: String, button: String, isDestructive: Bool = false, text: AppText, on window: NSWindow
    ) async -> Bool {
        let alert = NSAlert()
        alert.messageText = question
        alert.informativeText = note
        alert.addButton(withTitle: button).hasDestructiveAction = isDestructive
        alert.addButton(withTitle: text.cancel)
        return await alert.beginSheetModal(for: window.frontmostSheet) == .alertFirstButtonReturn
    }
}
