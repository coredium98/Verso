import Foundation

/// The language of Verso comes from macOS, which also has one for each app.
enum MacLanguage {
    /// System Settings › General › Language & Region.
    static let settingsPage = URL(string: "x-apple.systempreferences:com.apple.Localization-Settings.extension")!

    private static let choice = "AppleLanguages"
    private static let isCleaned = "LanguageComesFromMac"
    private static let known = ["en", "fr"]

    /// The language that macOS chose for Verso when it opened.
    static var current: String { language(of: Locale.preferredLanguages) }

    static func language(of preferred: [String]) -> String {
        Bundle.preferredLocalizations(from: known, forPreferences: preferred).first ?? "en"
    }

    /// Earlier versions wrote their language here at each launch, even when nobody had chosen one.
    /// The same language as the Mac is no choice: Verso then follows the Mac again. Another one
    /// stays, as if the person had chosen it in System Settings.
    static func forgetOldChoice(
        in defaults: UserDefaults = .standard, app: String? = Bundle.main.bundleIdentifier,
        mac: [String]? = UserDefaults.standard.persistentDomain(forName: UserDefaults.globalDomain)?[choice] as? [String]
    ) {
        guard !defaults.bool(forKey: isCleaned) else { return }
        defaults.set(true, forKey: isCleaned)
        let own = app.flatMap(defaults.persistentDomain(forName:))?[choice] as? [String]
        if let own, let mac, language(of: own) == language(of: mac) { defaults.removeObject(forKey: choice) }
    }
}
