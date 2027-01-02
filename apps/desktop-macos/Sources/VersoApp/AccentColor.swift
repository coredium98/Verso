import AppKit
import SwiftUI
import VersoSystem

extension WatchedFolders.AccentColor {
    private static let setting = "AppleAccentColor"

    /// Gives this colour to every control of Verso, and of no other app.
    ///
    /// AppKit has no documented way to do it. macOS keeps the colour of System Settings under this
    /// name, and an app that has its own value uses it first. If a later macOS ignores it, Verso
    /// only follows the colour of the Mac again.
    func apply(to defaults: UserDefaults = .standard) {
        let own = Bundle.main.bundleIdentifier.flatMap(defaults.persistentDomain(forName:))
        guard own?[Self.setting] as? Int != number else { return }
        if let number {
            defaults.set(number, forKey: Self.setting)
        } else {
            defaults.removeObject(forKey: Self.setting)
        }
        // What System Settings sends. Each app then reads its own colour again.
        DistributedNotificationCenter.default().postNotificationName(
            Notification.Name("AppleAquaColorVariantChanged"), object: nil, deliverImmediately: true
        )
    }

    @MainActor private static var shownLogo = Self.system

    /// Gives this colour to the logo while Verso is open. The file of the app keeps the rose one: an
    /// app that changes its own file damages its signature.
    @MainActor func showLogo() {
        let color = self == .system ? Self.ofMac() : self
        guard Self.shownLogo != color else { return }
        Self.shownLogo = color
        // There is none for pink, nor for a Mac with many colours: macOS then shows the logo of the app.
        let file = Bundle.main.url(forResource: color.rawValue, withExtension: "png", subdirectory: "Logos")
        NSApp.applicationIconImage = file.flatMap(NSImage.init(contentsOf:))
    }

    /// The colour chosen in System Settings, or `system` when the Mac leaves it to each app.
    static func ofMac(_ defaults: UserDefaults = .standard) -> Self {
        let number = defaults.object(forKey: setting) as? Int
        return allCases.first { $0.number == number } ?? .system
    }

    /// How macOS writes this colour. Nothing when Verso follows the Mac.
    private var number: Int? {
        switch self {
        case .system: nil
        case .graphite: -1
        case .red: 0
        case .orange: 1
        case .yellow: 2
        case .green: 3
        case .blue: 4
        case .purple: 5
        case .pink: 6
        }
    }

    /// The disc of this colour in the settings. The system colours with these names are different:
    /// their pink is almost their red.
    fileprivate var swatch: AnyShapeStyle {
        switch self {
        case .system:
            AnyShapeStyle(AngularGradient(
                colors: [.pink, .purple, .blue, .green, .yellow, .orange, .red, .pink], center: .center
            ))
        case .blue: Self.disc(0x007AFF)
        case .purple: Self.disc(0x953D96)
        case .pink: Self.disc(0xF74F9E)
        case .red: Self.disc(0xE0383E)
        case .orange: Self.disc(0xF7821B)
        case .yellow: Self.disc(0xFFC726)
        case .green: Self.disc(0x62BA46)
        case .graphite: Self.disc(0x989898)
        }
    }

    private static func disc(_ rgb: Int) -> AnyShapeStyle {
        let part = { (shift: Int) in Double(rgb >> shift & 0xFF) / 255 }
        return AnyShapeStyle(Color(red: part(16), green: part(8), blue: part(0)))
    }
}

/// The row of discs of System Settings, with the name of the chosen colour below.
struct AccentColorPicker: View {
    let chosen: WatchedFolders.AccentColor
    let text: AppText
    let choose: (WatchedFolders.AccentColor) -> Void

    var body: some View {
        LabeledContent(text.accentColor) {
            HStack(alignment: .top, spacing: 8) {
                ForEach(WatchedFolders.AccentColor.allCases, id: \.self) { color in
                    disc(color)
                }
            }
            .padding(.bottom, 16)
        }
    }

    private func disc(_ color: WatchedFolders.AccentColor) -> some View {
        let isChosen = color == chosen
        let name = text.accentColorName(color)
        return Button { choose(color) } label: {
            Circle()
                .fill(color.swatch)
                .strokeBorder(.primary.opacity(0.2), lineWidth: 1)
                .overlay {
                    if isChosen { Circle().fill(.white).shadow(radius: 1).frame(width: 6, height: 6) }
                }
                .frame(width: 20, height: 20)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .overlay(alignment: .bottom) {
            if isChosen {
                Text(name).textStyle(.caption1).foregroundStyle(.secondary).fixedSize().offset(y: 18)
            }
        }
        .help(name)
        .accessibilityLabel(name)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }
}
