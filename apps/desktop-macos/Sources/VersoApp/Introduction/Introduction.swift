/// The pages that welcome someone, or what is new after an update. The shared core writes them.
struct Introduction: Decodable, Equatable, Sendable {
    enum Kind: String, Decodable, Sendable {
        case welcome, news
    }

    struct Item: Decodable, Equatable, Sendable {
        /// The name of an icon.
        let symbol: String
        let title: String
        let text: String
    }

    struct Page: Decodable, Equatable, Sendable {
        let title: String
        let note: String
        let items: [Item]
    }

    let kind: Kind
    let pages: [Page]
}

extension MainWindowController {
    /// Shows what the person asks for or, without `asked`, what they have not seen yet.
    func introduce(_ asked: Introduction.Kind? = nil) {
        Task {
            let request = asked.map { ["page": $0.rawValue] } ?? [:]
            let found: Introduction? = try? await daemon.folders.ask("getIntroduction", request)
            guard let found, isWindowOpen, !hasSheet else { return }
            let needsFolder = found.kind == .welcome && model.folders.isEmpty
            present { close in
                IntroductionView(introduction: found, needsFolder: needsFolder, text: model.text) { [weak self] choosesFolder in
                    close()
                    guard let self else { return }
                    Task { await self.daemon.folders.change("introductionSeen", [String: String]()) }
                    if choosesFolder { self.addFolder() }
                }
            }
        }
    }
}

extension AppText {
    var welcomeToVerso: String { text("Welcome to Verso", "Bienvenue dans Verso") }
    var whatsNew: String { text("What’s New in Verso", "Nouveautés de Verso") }
    var continueToNextPage: String { text("Continue", "Continuer") }
    var previousPage: String { text("Back", "Retour") }
    func page(_ number: Int, of count: Int) -> String {
        text("Page \(number) of \(count)", "Page \(number) sur \(count)")
    }
}
