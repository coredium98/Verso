import SwiftUI

/// A few pages with large icons and little text. They can be left at any time.
struct IntroductionView: View {
    let introduction: Introduction
    /// Nothing is watched yet: the last page opens the first folder.
    let needsFolder: Bool
    let text: AppText
    /// Ends the pages. `true` to choose a folder.
    let finish: (Bool) -> Void

    @State private var index = 0
    @Environment(\.accessibilityReduceMotion) private var reducesMotion
    @AccessibilityFocusState private var readTitle: Int?

    private var pages: [Introduction.Page] { introduction.pages }
    private var isLast: Bool { index == pages.count - 1 }

    var body: some View {
        VStack(spacing: 24) {
            // Every page takes the place of the longest one, so that the buttons never move.
            ZStack(alignment: .top) {
                ForEach(pages.indices, id: \.self) { number in
                    page(number)
                        .opacity(number == index ? 1 : 0)
                        .accessibilityHidden(number != index)
                }
            }
            VStack(spacing: 16) {
                if pages.count > 1 { dots }
                buttons
            }
        }
        .padding(EdgeInsets(top: 32, leading: 40, bottom: 20, trailing: 40))
        .frame(width: 560)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func page(_ number: Int) -> some View {
        let page = pages[number]
        return VStack(spacing: 28) {
            VStack(spacing: 6) {
                if number == 0 {
                    Image(nsImage: NSApp.applicationIconImage)
                        .resizable()
                        .frame(width: 80, height: 80)
                        .accessibilityHidden(true)
                }
                Text(page.title)
                    .textStyle(.largeTitle)
                    .fontWeight(.bold)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityFocused($readTitle, equals: number)
                Text(page.note).textStyle(.title3).foregroundStyle(.secondary)
            }
            .multilineTextAlignment(.center)
            VStack(alignment: .leading, spacing: 20) {
                ForEach(page.items, id: \.title, content: item)
            }
        }
        .frame(maxWidth: .infinity)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func item(_ item: Introduction.Item) -> some View {
        HStack(spacing: 16) {
            if let symbol = Symbol(rawValue: item.symbol) {
                Image(symbol: symbol)
                    .font(.system(size: 26))
                    .foregroundStyle(.tint)
                    .frame(width: 44)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title).textStyle(.title3).fontWeight(.semibold)
                Text(item.text).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }

    private var buttons: some View {
        HStack {
            if index > 0 { Button(text.previousPage) { go(to: index - 1) } }
            Spacer()
            // Escape always leaves, also when the other button is enough to say it.
            let canWait = !isLast || needsFolder
            Button(text.notNow) { finish(false) }
                .keyboardShortcut(.cancelAction)
                .opacity(canWait ? 1 : 0)
                .accessibilityHidden(!canWait)
            Button(isLast ? (needsFolder ? text.chooseFolder : text.done) : text.continueToNextPage) {
                if isLast { finish(needsFolder) } else { go(to: index + 1) }
            }
            .keyboardShortcut(.defaultAction)
        }
        .controlSize(.large)
    }

    private var dots: some View {
        HStack(spacing: 8) {
            ForEach(pages.indices, id: \.self) { number in
                Circle().fill(number == index ? .primary : .quaternary).frame(width: 7, height: 7)
            }
        }
        .accessibilityElement()
        .accessibilityLabel(text.page(index + 1, of: pages.count))
    }

    private func go(to number: Int) {
        withAnimation(reducesMotion ? nil : .easeInOut(duration: 0.2)) { index = number }
        readTitle = number
    }
}
