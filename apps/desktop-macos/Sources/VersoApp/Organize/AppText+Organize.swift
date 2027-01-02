import Foundation
import VersoSystem

/// The texts of the Organization screen: how the photos are named, and what was renamed lately.
extension AppText {
    // Subfolders
    var subfolderColumn: String { text("Subfolder", "Sous-dossier") }
    var nameColumn: String { text("Photo Name", "Nom des photos") }
    var nextColumn: String { text("Next Photo", "Prochaine photo") }
    var filesColumn: String { text("Files", "Fichiers") }
    var unnumbered: String { text("Without a Number", "Sans numéro") }
    var activeColumn: String { text("On", "Actif") }
    func activeHint(_ name: String) -> String {
        text("Number the new photos of \(name)", "Numéroter les nouvelles photos de \(name)")
    }
    func title(_ filter: OrganizeModel.Filter) -> String {
        switch filter {
        case .all: text("All", "Tous")
        case .custom: text("Customized", "Personnalisés")
        case .paused: text("Names Kept", "Noms gardés")
        }
    }
    var subfoldersShown: String { text("Subfolders to show", "Sous-dossiers à afficher") }
    func subfolderCount(_ number: Int) -> String {
        count(number, ("# subfolder", "# subfolders"), ("# sous-dossier", "# sous-dossiers"))
    }
    func subfolderCount(_ number: Int, of all: Int) -> String {
        text("\(number.formatted()) of ", "\(number.formatted()) sur ") + subfolderCount(all)
    }
    var noSubfolder: String { text("No Subfolders", "Aucun sous-dossier") }
    var noSubfolderNote: String {
        text(
            "Create one here or in the Finder.",
            "Créez-en un ici ou dans le Finder."
        )
    }
    var noMatchNote: String { text("No subfolder matches.", "Aucun sous-dossier ne correspond.") }
    var showAllSubfolders: String { text("Show All Subfolders", "Afficher tous les sous-dossiers") }
    var subfolderName: String { text("Name", "Nom") }
    func newSubfolderTitle(in folder: String) -> String {
        text("New Subfolder in “\(folder)”", "Nouveau sous-dossier dans « \(folder) »")
    }
    var showUnnumbered: String { text("Show These Photos", "Afficher ces photos") }
    var showPhotos: String { text("Show Photos", "Afficher les photos") }
    var copyPath: String { text("Copy Path", "Copier le chemin") }
    var pauseSubfolder: String { text("Stop Numbering New Photos", "Ne plus numéroter les nouvelles photos") }
    var resumeSubfolder: String { text("Number New Photos", "Numéroter les nouvelles photos") }
    var cleanSpaces: String { text("Clean Up Spaces…", "Nettoyer les espaces…") }
    var numberFiles: String { text("Number the Files…", "Numéroter les fichiers…") }
    func numberFiles(_ number: Int) -> String {
        count(number, ("Number # File…", "Number # Files…"), ("Numéroter # fichier…", "Numéroter # fichiers…"))
    }

    // Names
    var names: String { text("Names", "Noms") }
    var rememberedFolders: String { text("Sorted Automatically", "Rangé automatiquement") }
    var rememberedFoldersNote: String {
        text(
            "You asked Verso to always put these new photos at the same place.",
            "Vous avez demandé à Verso de toujours mettre ces nouvelles photos au même endroit."
        )
    }
    func photosNamed(_ word: String) -> String { text("“\(word)” photos", "Photos « \(word) »") }
    var staysAtTop: String { text("Stay where they are", "Restent où elles sont") }
    var forgetFolder: String { text("Forget", "Oublier") }
    var wholeFolder: String { text("Whole Folder", "Tout le dossier") }
    var numberNewPhotos: String { text("Number new photos", "Numéroter les nouvelles photos") }
    var nameUsed: String { text("Photo name", "Nom des photos") }
    var nameFromFolder: String { text("Automatic: the name of the folder.", "Automatique : le nom du dossier.") }
    var nameFromPhotos: String {
        text("Automatic: the name that the photos already have.", "Automatique : le nom que les photos ont déjà.")
    }
    var useAutomaticName: String { text("Use the Automatic Name", "Revenir au nom automatique") }
    func earlierNames(_ names: [String]) -> String {
        text("Earlier names: ", "Noms précédents : ") + names.formatted(.list(type: .and).locale(locale))
    }
    var series: String { text("Series to continue", "Série à continuer") }
    var organizeSeries: String { text("Organize the Series…", "Organiser les séries…") }
    var nextName: String { text("Next photo", "Prochaine photo") }
    var resetSettings: String { text("Use the Folder’s Settings", "Reprendre les réglages du dossier") }
    var numbers: String { text("Numbers", "Numéros") }
    var sameAsFolder: String { text("Like the folder", "Comme le dossier") }
    func title(_ counter: NamingRules.Counter) -> String {
        switch counter {
        case .perPrefix: text("By Name", "Par nom")
        case .perFolder: text("Continuous", "En continu")
        }
    }
    func note(_ counter: NamingRules.Counter) -> String {
        switch counter {
        case .perPrefix: text("Each name starts at 1.", "Chaque nom repart à 1.")
        case .perFolder:
            text("The numbers continue from one name to the next.", "Les numéros continuent d’un nom à l’autre.")
        }
    }
    var photosToName: String { text("Give names", "Nommer") }
    func title(_ target: WatchedFolders.TargetMode) -> String {
        switch target {
        case .subfolders: text("In subfolders", "Les sous-dossiers")
        case .directFolder: text("In this folder", "Ce dossier")
        }
    }
    func note(_ target: WatchedFolders.TargetMode) -> String {
        switch target {
        case .subfolders:
            text("Each subfolder gives its own name to its photos.", "Chaque sous-dossier donne son propre nom à ses photos.")
        case .directFolder:
            text("The photos placed directly in this folder get its name.", "Les photos placées directement dans ce dossier prennent son nom.")
        }
    }
    var namesKept: String { text("New photos keep their names.", "Les nouvelles photos gardent leurs noms.") }
    var separator: String { text("Before the number", "Avant le numéro") }
    /// An example says more than the name of the sign.
    func separatorName(_ separator: String) -> String { "\(text("Name", "Nom"))\(separator)1" }
    var digits: String { text("Digits", "Chiffres") }
    var fileKinds: String { text("Files", "Fichiers") }
    func title(_ files: NamingRules.Files) -> String {
        switch files {
        case .photosAndVideos: text("Photos and videos", "Photos et vidéos")
        case .photosOnly: text("Photos only", "Photos seulement")
        case .videosOnly: text("Videos only", "Vidéos seulement")
        case .allFiles: text("All files", "Tous les fichiers")
        }
    }
    var includeNested: String { text("Include subfolders of subfolders", "Inclure les sous-dossiers des sous-dossiers") }
    var tidyNames: String { text("Tidy the names of new subfolders", "Corriger le nom des nouveaux sous-dossiers") }
    var tidyNamesNote: String {
        text("A capital letter first, and no extra spaces.", "Une majuscule au début, et pas d’espaces en trop.")
    }
    var lowercaseExtension: String { text("Extension in lowercase (.jpg)", "Extension en minuscules (.jpg)") }

    // Recent activity
    var recentActivity: String { text("Recent Activity", "Activité récente") }
    var noActivity: String { text("Nothing Renamed Yet", "Rien n’a encore été renommé") }
    var noActivityNote: String {
        text(
            "The photos that change name appear here.",
            "Les photos qui changent de nom apparaissent ici."
        )
    }
    var clearList: String { text("Clear List", "Vider la liste") }
    var clearListNote: String { text("The photos keep their names.", "Les photos gardent leurs noms.") }
    var movedToTrash: String { text("Moved to the Trash", "Mise à la corbeille") }
    var copyName: String { text("Copy Name", "Copier le nom") }
    func undoChange(_ name: String) -> String { text("Undo for \(name)", "Annuler pour \(name)") }
    func day(_ date: Date) -> String {
        let style = Date.FormatStyle(date: .complete, time: .omitted, locale: locale)
        if Calendar.current.isDateInToday(date) { return text("Today", "Aujourd’hui") }
        if Calendar.current.isDateInYesterday(date) { return text("Yesterday", "Hier") }
        return date.formatted(style)
    }
    func time(_ date: Date) -> String {
        date.formatted(Date.FormatStyle(date: .omitted, time: .shortened, locale: locale))
    }
}
