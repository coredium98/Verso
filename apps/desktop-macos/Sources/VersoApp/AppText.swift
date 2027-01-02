import Foundation
import VersoMetadata
import VersoSystem

/// The texts that macOS shows around the interface: menus, toolbar and sidebar.
///
/// Every text is written in both languages on the same line, so none can be missing. The texts of the
/// interface itself are in `apps/web/src/i18n`.
struct AppText: Equatable, Sendable {
    let isEnglish: Bool

    init(language: String) {
        isEnglish = language == "en"
    }

    var languageCode: String { isEnglish ? "en" : "fr" }

    func text(_ english: String, _ french: String) -> String {
        isEnglish ? english : french
    }

    // Verso menu
    var about: String { text("About Verso", "À propos de Verso") }
    var settings: String { text("Settings…", "Réglages…") }
    var checkForUpdates: String { text("Check for Updates…", "Rechercher les mises à jour…") }
    var pauseWatching: String { text("Stop Looking for New Photos", "Ne plus rechercher les nouvelles photos") }
    var resumeWatching: String { text("Look for New Photos", "Rechercher les nouvelles photos") }
    var showInMenuBar: String { text("Show in Menu Bar", "Afficher dans la barre des menus") }
    var services: String { text("Services", "Services") }
    var hideApp: String { text("Hide Verso", "Masquer Verso") }
    var hideOthers: String { text("Hide Others", "Masquer les autres") }
    var showAll: String { text("Show All", "Tout afficher") }
    var quit: String { text("Quit Verso", "Quitter Verso") }

    // File menu
    var file: String { text("File", "Fichier") }
    var addFolder: String { text("Add Folder…", "Ajouter un dossier…") }
    var newSubfolder: String { text("New Subfolder…", "Nouveau sous-dossier…") }
    var newAlbum: String { text("New Album", "Nouvel album") }
    var newAlbumWithSelection: String { text("New Album with Selection", "Nouvel album avec la sélection") }
    var newSmartAlbum: String { text("New Smart Album…", "Nouvel album intelligent…") }
    var untitledAlbum: String { text("Untitled Album", "Album sans titre") }
    var backUp: String { text("Back Up…", "Sauvegarder…") }
    var printPhotos: String { text("Print…", "Imprimer…") }
    var closeWindow: String { text("Close Window", "Fermer la fenêtre") }

    // File choosers
    var watchFolder: String { text("Choose", "Choisir") }
    var grantAccess: String { text("Grant Access", "Autoriser l’accès") }
    var exportPDF: String { text("Export PDF", "Exporter PDF") }
    var exportInventoryHere: String { text("Export the List", "Exporter la liste") }
    var exportHere: String { text("Export Here", "Exporter ici") }
    var exportPhotosMessage: String {
        text(
            "Choose a destination folder for exported share-ready photos (master originals stay untouched).",
            "Choisissez le dossier où exporter les copies prêtes à partager (vos fichiers originaux restent intacts)."
        )
    }

    var backUpHere: String { text("Back Up Here", "Sauvegarder ici") }
    var backUpHereMessage: String {
        text(
            "Choose a disk other than the one that holds your photos. Verso makes a “Verso Backup” folder there.",
            "Choisissez un autre disque que celui de vos photos. Verso y crée un dossier « Verso Backup »."
        )
    }

    var restoreHere: String { text("Copy Here", "Copier ici") }
    var restoreHereMessage: String {
        text(
            "Verso makes a “Restored Photos” folder there and copies the photos of the last backup into it.",
            "Verso y crée un dossier « Photos restaurées » et y copie les photos de la dernière sauvegarde."
        )
    }

    // Edit menu
    var edit: String { text("Edit", "Édition") }
    var undo: String { text("Undo", "Annuler") }
    var redo: String { text("Redo", "Rétablir") }
    func undo(_ action: ActionLabel?) -> String { action.map { "\(undo) \(name(of: $0))" } ?? undo }
    func redo(_ action: ActionLabel?) -> String { action.map { "\(redo) \(name(of: $0))" } ?? redo }

    private func name(of action: ActionLabel) -> String {
        switch action {
        case .rename: text("Rename", "le renommage")
        case .move: text("Move", "le déplacement")
        case .trash: text("Move to Trash", "la mise à la corbeille")
        case .merge: text("Merge", "la fusion")
        case .details: text("Change of Details", "la modification des détails")
        case .rotate: text("Rotate", "la rotation")
        case .createAlbum: text("New Album", "la création de l’album")
        case .renameAlbum: text("Rename Album", "le renommage de l’album")
        case .changeAlbumSearch: text("Change of Album", "la modification de l’album")
        case .removeAlbum: text("Delete Album", "la suppression de l’album")
        case .addToAlbum: text("Add to Album", "l’ajout à l’album")
        case .removeFromAlbum: text("Remove from Album", "le retrait de l’album")
        case .stopWatching: text("Remove Folder", "le retrait du dossier")
        case .lifeYears: text("Change of Years", "la modification des années")
        case .answer: text("Answer", "la réponse")
        }
    }

    var cut: String { text("Cut", "Couper") }
    var copy: String { text("Copy", "Copier") }
    var paste: String { text("Paste", "Coller") }
    var selectAll: String { text("Select All", "Tout sélectionner") }
    var find: String { text("Find…", "Rechercher…") }

    // View menu
    var view: String { text("View", "Présentation") }
    var overview: String { text("Overview", "Aperçu") }
    var photos: String { text("Photos", "Photos") }
    var organization: String { text("Organization", "Organisation") }
    var showSidebar: String { text("Show Sidebar", "Afficher la barre latérale") }
    var hideSidebar: String { text("Hide Sidebar", "Masquer la barre latérale") }
    var showInspector: String { text("Show Inspector", "Afficher l’inspecteur") }
    var hideInspector: String { text("Hide Inspector", "Masquer l’inspecteur") }
    var quickLook: String { text("Quick Look", "Coup d’œil") }
    var customizeToolbar: String { text("Customize Toolbar…", "Personnaliser la barre d’outils…") }
    var enterFullScreen: String { text("Enter Full Screen", "Activer le mode plein écran") }
    var exitFullScreen: String { text("Exit Full Screen", "Quitter le mode plein écran") }

    // Photo menu
    var photo: String { text("Photo", "Photo") }
    var openPhoto: String { text("Open Large", "Ouvrir en grand") }
    var openPhotosWith: String { text("Open With", "Ouvrir avec") }
    var addPhotosToAlbum: String { text("Add to Album", "Ajouter à un album") }
    var otherAlbum: String { text("Other Album…", "Autre album…") }
    func defaultApp(_ name: String) -> String { text("\(name) (default)", "\(name) (par défaut)") }
    var editInAnotherApp: String { text("Edit in Another App…", "Modifier dans une autre app…") }
    func editInApp(_ name: String) -> String { text("Edit in \(name)", "Modifier dans \(name)") }
    var chooseEditor: String { text("Choose the app that edits your photos.", "Choisissez l’app qui modifie vos photos.") }
    var choose: String { text("Choose", "Choisir") }
    func newPhotoApp(_ name: String) -> String { text("\(name) can edit your photos.", "\(name) peut modifier vos photos.") }
    func useApp(_ name: String) -> String { text("Use \(name)", "Utiliser \(name)") }
    func newEditor(_ name: String) -> String {
        text("“Edit in \(name)” is in the Photo menu.", "« Modifier dans \(name) » est dans le menu Photo.")
    }
    var openWithOther: String { text("Other…", "Autre…") }
    var openWithChosenApp: String { text("Open", "Ouvrir") }
    func chooseApp(for photos: [URL]) -> String {
        guard photos.count == 1, let name = photos.first?.lastPathComponent else {
            return text(
                "Choose an application to open the \(photos.count) items.",
                "Choisissez une application pour ouvrir les \(photos.count) éléments."
            )
        }
        return text(
            "Choose an application to open the document “\(name)”.",
            "Choisissez une application pour ouvrir le document « \(name) »."
        )
    }
    var toggleFavorite: String { text("Favorite", "Favori") }
    var renamePhoto: String { text("Rename…", "Renommer…") }
    var movePhotos: String { text("Move to…", "Déplacer vers…") }
    var rotateLeft: String { text("Rotate Left", "Pivoter à gauche") }
    var rotateHint: String {
        text("Rotate Left. Hold Option to rotate right.", "Pivoter à gauche. Avec la touche Option : à droite.")
    }
    var editPhoto: String { text("Edit", "Modifier") }
    var rotateRight: String { text("Rotate Right", "Pivoter à droite") }
    var cropPhoto: String { text("Crop and Straighten…", "Recadrer et redresser…") }
    var trashPhotos: String { text("Move to Trash", "Mettre à la corbeille") }

    // Folder menu
    var folder: String { text("Folder", "Dossier") }
    var noFolder: String { text("No Folder Selected", "Aucun dossier sélectionné") }

    // Window and Help menus
    var window: String { text("Window", "Fenêtre") }
    var minimize: String { text("Minimize", "Placer dans le Dock") }
    var zoom: String { text("Zoom", "Réduire/agrandir") }
    var bringAllToFront: String { text("Bring All to Front", "Tout ramener au premier plan") }
    var help: String { text("Help", "Aide") }
    var versoHelp: String { text("Verso Help", "Aide Verso") }
    var reportProblem: String { text("Report a Problem on GitHub…", "Signaler un problème sur GitHub…") }

    // Toolbar
    var sections: String { text("View", "Présentation") }
    var scan: String { text("Refresh", "Actualiser") }
    var scanHint: String { text("Look for new photos in this folder", "Rechercher les nouvelles photos de ce dossier") }
    var folderActions: String { text("Actions", "Actions") }
    var folderActionsHint: String { text("Actions for this folder", "Actions pour ce dossier") }
    var inspector: String { text("Inspector", "Inspecteur") }

    // Sidebar
    var folders: String { text("Folders", "Dossiers") }
    var albums: String { text("Albums", "Albums") }
    var watchingPaused: String { text("New photos: paused", "Nouvelles photos : en pause") }
    var resume: String { text("Resume", "Reprendre") }
    var analyzing: String { text("Analyzing photos", "Analyse des photos") }
    var analysisPaused: String { text("Analysis paused", "Analyse en pause") }
    var analysisWaitsForPower: String {
        text("The analysis continues when your Mac is plugged in.", "L’analyse continue quand votre Mac est branché.")
    }
    var analysisWaitsForCooling: String {
        text("The analysis continues when your Mac is less warm.", "L’analyse continue quand votre Mac est moins chaud.")
    }
    var pauseAnalysis: String { text("Pause Analysis", "Suspendre l’analyse") }
    var resumeAnalysis: String { text("Resume Analysis", "Reprendre l’analyse") }

    // Settings
    var general: String { text("General", "Général") }
    var analysis: String { text("Photo Analysis", "Analyse des photos") }
    var protection: String { text("Protection", "Protection") }
    var updates: String { text("Updates", "Mises à jour") }
    var settingFailed: String { text("Verso could not do this.", "Verso n’a pas pu le faire.") }
    var accentColor: String { text("Color", "Couleur") }
    func accentColorName(_ color: WatchedFolders.AccentColor) -> String {
        switch color {
        case .system: text("System", "Système")
        case .blue: text("Blue", "Bleu")
        case .purple: text("Purple", "Violet")
        case .pink: text("Pink", "Rose")
        case .red: text("Red", "Rouge")
        case .orange: text("Orange", "Orange")
        case .yellow: text("Yellow", "Jaune")
        case .green: text("Green", "Vert")
        case .graphite: text("Graphite", "Graphite")
        }
    }
    var textSize: String { text("Text Size", "Taille du texte") }
    var textSizeNormal: String { text("Standard", "Standard") }
    var textSizeLarge: String { text("Large", "Grande") }
    var language: String { text("Language", "Langue") }
    var languageName: String { text("English", "Français") }
    var changeLanguage: String { text("Change…", "Changer…") }
    var macSettingsNote: String {
        text(
            "Light or dark comes from your Mac. Its settings also have the language: choose Verso under Applications, then open Verso again.",
            "Le clair ou le sombre vient de votre Mac. La langue se choisit aussi dans ses réglages : prenez Verso sous Applications, puis rouvrez Verso."
        )
    }
    var launchAtLogin: String { text("Open at Login", "Ouvrir à l’ouverture de session") }
    var analyzedPhotos: String { text("Analyzed Photos", "Photos analysées") }
    var foundFaces: String { text("Faces Found", "Visages trouvés") }
    var dismissedSuggestions: String { text("Dismissed Suggestions", "Suggestions ignorées") }
    var restoreSuggestions: String { text("Suggest Them Again", "Tout proposer à nouveau") }
    /// A suggestion was refused, or an event was confirmed.
    var answerKept: String { text("Noted.", "C’est noté.") }
    var analysisSize: String { text("Space Used", "Espace utilisé") }
    var analysisNote: String {
        text(
            "Faces, text and scenes are recognized on this Mac. No photo is sent anywhere.",
            "Les visages, le texte et les scènes sont reconnus sur ce Mac. Aucune photo n’est envoyée ailleurs."
        )
    }
    var clearAnalysis: String { text("Start Over…", "Tout recommencer…") }
    var clearAnalysisQuestion: String {
        text("Analyze all photos again?", "Analyser de nouveau toutes les photos ?")
    }
    var clearAnalysisNote: String {
        text(
            "Verso forgets what it found, the events you confirmed and the suggestions you dismissed. Your photos do not change.",
            "Verso oublie ce qu’il a trouvé, les événements confirmés et les suggestions ignorées. Vos photos ne changent pas."
        )
    }
    var clearAnalysisConfirm: String { text("Start Over", "Tout recommencer") }
    var protectOriginals: String { text("Protect Original Files", "Protéger les fichiers originaux") }
    var protectOriginalsNote: String {
        text(
            "Verso cannot rename or change them. Exports, restored copies and albums still work.",
            "Verso ne peut ni les renommer ni les modifier. Les exports, les copies restaurées et les albums restent possibles."
        )
    }
    var inventory: String { text("List of All Photos", "Liste de toutes les photos") }
    var inventoryNote: String {
        text(
            "Dates, places, people and captions, in a file for Excel and a file for other apps.",
            "Dates, lieux, personnes et légendes, dans un fichier pour Excel et un autre pour les autres apps."
        )
    }
    var exportInventory: String { text("Export…", "Exporter…") }
    func inventoryExported(_ count: Int) -> String {
        text("Exported photos: \(count.formatted())", "Photos exportées : \(count.formatted())")
    }
    var otherContacts: String { text("Contacts of Google, Outlook and others", "Contacts de Google, d’Outlook et d’autres") }
    var otherContactsNote: String {
        text(
            "Export your contacts there, then choose the file here (.vcf or .csv). Verso suggests their names in your photos. It keeps only the names and the birth years, on this Mac.",
            "Exportez-y vos contacts, puis choisissez le fichier ici (.vcf ou .csv). Verso propose leurs noms dans vos photos. Il garde seulement les noms et les années de naissance, sur ce Mac."
        )
    }
    var askFamily: String { text("Ask the Family…", "Demander à la famille…") }
    var readAnswers: String { text("Read Answers…", "Lire les réponses…") }
    var createHere: String { text("Create", "Créer") }
    var questionnaireFolder: String {
        text("Choose where to save the questionnaire.", "Choisissez où enregistrer le questionnaire.")
    }
    var openAnswers: String { text("Open", "Ouvrir") }
    var openAnswersMessage: String {
        text(
            "Choose the text file or the PDF that holds the answers. The questionnaire itself also works, to type what is on paper.",
            "Choisissez le fichier texte ou le PDF qui contient les réponses. Le questionnaire lui-même va aussi, pour écrire ce qui est sur papier."
        )
    }
    var importContacts: String { text("Import…", "Importer…") }
    var importContactsHere: String { text("Import", "Importer") }
    var importContactsMessage: String {
        text(
            "Choose the file that you exported from Google Contacts, Outlook or another app.",
            "Choisissez le fichier exporté de Google Contacts, d’Outlook ou d’une autre app."
        )
    }
    func contactCount(_ count: Int) -> String {
        text("Imported contacts: \(count.formatted())", "Contacts importés : \(count.formatted())")
    }
    func contactsAdded(_ count: Int) -> String {
        text("New in this file: \(count.formatted())", "Nouveaux dans ce fichier : \(count.formatted())")
    }
    func yearsOfContacts(_ count: Int) -> String {
        text("Birth years from your contacts: \(count.formatted())", "Années de naissance tirées de vos contacts : \(count.formatted())")
    }
    func yearsTaken(_ count: Int) -> String {
        count == 1
            ? text("1 birth year was added from your contacts.", "1 année de naissance a été ajoutée depuis vos contacts.")
            : text("\(count.formatted()) birth years were added from your contacts.", "\(count.formatted()) années de naissance ont été ajoutées depuis vos contacts.")
    }
    var forgetContacts: String { text("Remove", "Retirer") }
    var backup: String { text("Backup on Another Disk", "Sauvegarde sur un autre disque") }
    var backupNote: String {
        text(
            "A second copy of your folders, compared with the originals and kept up to date. Nothing in it is ever deleted. The libraries of other apps are not copied.",
            "Une deuxième copie de vos dossiers, comparée aux originaux et tenue à jour. Rien n’y est jamais effacé. Les photothèques d’autres apps ne sont pas copiées."
        )
    }
    var chooseDisk: String { text("Choose Disk…", "Choisir un disque…") }
    var changeDisk: String { text("Change…", "Changer…") }
    var backUpNow: String { text("Back Up Now", "Sauvegarder maintenant") }
    var checkCopies: String { text("Check Every Copy", "Vérifier toutes les copies") }
    var stop: String { text("Stop", "Arrêter") }
    var stopping: String { text("Stopping…", "Arrêt en cours…") }
    var backupPreparing: String { text("Looking for what changed…", "Recherche de ce qui a changé…") }
    func restoreProgress(done: Int, total: Int) -> String {
        text("Restoring: \(done.formatted()) of \(total.formatted())", "Restauration : \(done.formatted()) sur \(total.formatted())")
    }
    func backupProgress(isChecking: Bool, done: Int, total: Int) -> String {
        let (done, total) = (done.formatted(), total.formatted())
        return isChecking
            ? text("Checking: \(done) of \(total)", "Vérification : \(done) sur \(total)")
            : text("Copying: \(done) of \(total)", "Copie : \(done) sur \(total)")
    }
    var backupNever: String { text("No backup yet", "Aucune sauvegarde pour l’instant") }
    private func longDate(_ date: Date) -> String {
        let locale = Locale(identifier: isEnglish ? "en" : "fr")
        return date.formatted(Date.FormatStyle(date: .long, time: .shortened, locale: locale))
    }
    func backupDone(_ date: Date, count: Int) -> String {
        let date = longDate(date)
        return text(
            "Last backup: \(date). Files with a good copy: \(count.formatted())",
            "Dernière sauvegarde : \(date). Fichiers avec une bonne copie : \(count.formatted())"
        )
    }
    var backupAutomatic: String { text("Back Up Automatically", "Sauvegarder automatiquement") }
    var backupAutomaticNote: String {
        text(
            "After the first backup: when the disk is connected, then once a day.",
            "Après la première sauvegarde : quand le disque est branché, puis une fois par jour."
        )
    }
    var backupCloud: String { text("Include Photos That Are Only in iCloud", "Inclure les photos qui sont seulement dans iCloud") }
    var backupCloudNote: String {
        text(
            "Verso downloads them one at a time, then frees the space on this Mac again.",
            "Verso les télécharge une à la fois, puis libère de nouveau l’espace sur ce Mac."
        )
    }
    var backupDisconnected: String { text("The disk is not connected.", "Le disque n’est pas branché.") }

    // Restoring from the backup
    var restore: String { text("Restore", "Restaurer") }
    var restoreLost: String { text("Missing Photos…", "Des photos manquantes…") }
    var restoreTitle: String { text("Restore Photos", "Restaurer des photos") }
    var restoreNote: String {
        text(
            "Only photos that are missing come back. Nothing is replaced: if another photo took the place, the one that comes back gets a number.",
            "Seules les photos absentes reviennent. Rien n’est remplacé : si une autre photo a pris la place, celle qui revient reçoit un numéro."
        )
    }
    var restoreLooking: String { text("Looking for missing photos…", "Recherche des photos absentes…") }
    var restoreNothing: String {
        text("No photo is missing in your folders.", "Aucune photo ne manque dans vos dossiers.")
    }
    func restoreMoment(_ date: Date?, count: Int) -> String {
        let count = count.formatted()
        guard let date else {
            return text("Missing since the last backup: \(count)", "Absentes depuis la dernière sauvegarde : \(count)")
        }
        return text(
            "Missing at the backup of \(longDate(date)): \(count)",
            "Absentes à la sauvegarde du \(longDate(date)) : \(count)"
        )
    }
    func restoreUncertain(_ count: Int) -> String {
        text(
            "Perhaps already there, edited: \(count.formatted())",
            "Peut-être déjà là, modifiées : \(count.formatted())"
        )
    }
    func restoreMore(_ count: Int) -> String {
        text("And \(count.formatted()) more", "Et \(count.formatted()) de plus")
    }
    func putBack(_ count: Int) -> String {
        text("Put Back \(count.formatted())", "Remettre \(count.formatted())")
    }
    var cancel: String { text("Cancel", "Annuler") }
    var restoreEverything: String { text("Copy Everything to a Folder…", "Tout copier dans un dossier…") }
    var restoreSettings: String { text("Bring Back Albums and Settings", "Reprendre les albums et les réglages") }
    var restoreSettingsNote: String {
        text(
            "Adds the albums, birth years, folder settings, preferences and rename history that are missing. What you changed since stays.",
            "Ajoute ce qui manque : albums, années de naissance, réglages des dossiers, préférences et historique des noms. Ce que vous avez changé depuis reste."
        )
    }
    var openEarlierVersions: String { text("Open Earlier Versions", "Ouvrir les anciennes versions") }
    var version: String { text("Version", "Version") }
    var checksForUpdates: String { text("Check for updates automatically", "Rechercher les mises à jour automatiquement") }
    var checkNow: String { text("Check Now", "Rechercher maintenant") }

    // Access to the Mac
    var apps: String { text("Apps", "Apps") }
    var photoEditor: String { text("Edit photos in", "Modifier les photos dans") }
    var photoEditorNote: String {
        text(
            "The Photo menu and a right click open this app. It changes the photo itself, and Verso shows the result.",
            "Le menu Photo et un clic droit ouvrent cette app. Elle change la photo elle-même, et Verso montre le résultat."
        )
    }
    var noPhotoEditor: String { text("No App", "Aucune app") }
    func appsOfMenu(_ shown: Int, of all: Int) -> String {
        text("Apps in “Open With”: \(shown) of \(all)", "Apps dans « Ouvrir avec » : \(shown) sur \(all)")
    }
    var addApp: String { text("Add an App…", "Ajouter une app…") }
    var chooseAppToAdd: String {
        text("Choose an app that opens photos.", "Choisissez une app qui ouvre des photos.")
    }
    var addChosenApp: String { text("Add", "Ajouter") }
    var permissions: String { text("Permissions", "Autorisations") }
    var permissionsNote: String {
        text(
            "macOS asks for permission the first time Verso needs it. Every choice can be changed later in System Settings.",
            "macOS demande la permission la première fois que Verso en a besoin. Chaque choix peut être changé plus tard dans Réglages Système."
        )
    }
    var accessAllowed: String { text("Allowed", "Autorisé") }
    var accessRefused: String { text("Not allowed", "Refusé") }
    var accessWaiting: String { text("Waiting for macOS…", "En attente de macOS…") }
    /// Apple keeps the word "Allow" for the alert of macOS, which this button opens.
    var requestAccess: String { text("Request Access…", "Demander l’accès…") }
    var openSystemSettings: String { text("Open System Settings", "Ouvrir Réglages Système") }
    var notNow: String { text("Not Now", "Plus tard") }

    func permissionName(_ permission: Permission) -> String {
        switch permission {
        case .photos: text("Photos", "Photos")
        case .contacts: text("Contacts", "Contacts")
        case .dictation: text("Dictation", "Dictée")
        }
    }

    func permissionPurpose(_ permission: Permission) -> String {
        switch permission {
        case .photos: text("To send photos to Apple Photos.", "Pour envoyer des photos vers Apple Photos.")
        case .contacts: text(
            "To name people, and to know in which year they were born.",
            "Pour nommer les personnes, et savoir en quelle année elles sont nées."
        )
        case .dictation: text(
            "To say the caption of a photo instead of typing it. macOS asks two questions: one to hear you, one to write what you say.",
            "Pour dire la légende d’une photo au lieu de l’écrire. macOS pose deux questions : une pour vous entendre, une pour écrire ce que vous dites."
        )
        }
    }

    func accessMissing(_ access: PrivacyAccess) -> String {
        switch access {
        case .photos: text("Verso does not have access to Photos.", "Verso n’a pas accès à Photos.")
        case .contacts: text("Verso does not have access to Contacts.", "Verso n’a pas accès à Contacts.")
        case .microphone: text("Verso does not have access to the microphone.", "Verso n’a pas accès au micro.")
        case .speech:
            text("Verso does not have access to speech recognition.", "Verso n’a pas accès à la reconnaissance vocale.")
        }
    }

    var accessAdvice: String {
        text("Turn on Verso in System Settings, then try again.", "Activez Verso dans Réglages Système, puis réessayez.")
    }

    // Icon in the menu bar
    var openWindow: String { text("Open Verso", "Ouvrir Verso") }
    var statusPaused: String { text("Verso: Paused", "Verso : en pause") }
    func statusWatching(_ count: Int) -> String {
        count == 1 ? text("Verso: 1 folder", "Verso : 1 dossier") : text("Verso: \(count) folders", "Verso : \(count) dossiers")
    }

    // Problems
    /// The title of an alert: what did not happen.
    func failed(_ command: String?) -> String {
        switch command {
        case "renamePhoto": text("The photo was not renamed.", "La photo n’a pas été renommée.")
        case "movePhotos": text("The photos did not move.", "Les photos n’ont pas été déplacées.")
        case "trashPhotos": text("The photos are not in the Trash.", "Les photos ne sont pas dans la corbeille.")
        case "mergeDuplicates": text("The photos were not merged.", "Les photos n’ont pas été fusionnées.")
        case "createAlbum": text("The album was not created.", "L’album n’a pas été créé.")
        case "renameAlbum": text("The album was not renamed.", "L’album n’a pas été renommé.")
        case "changeAlbumSearch": text("The album did not change.", "L’album n’a pas changé.")
        case "removeAlbum": text("The album was not deleted.", "L’album n’a pas été supprimé.")
        case "addPhotosToAlbum": text("The photos were not added to the album.", "Les photos n’ont pas été ajoutées à l’album.")
        case "removePhotosFromAlbum": text("The photos are still in the album.", "Les photos sont encore dans l’album.")
        case "createSubfolder": text("The subfolder was not created.", "Le sous-dossier n’a pas été créé.")
        case "removeRule": text("The folder is still in Verso.", "Le dossier est encore dans Verso.")
        case "updateRule": text("The setting did not change.", "Le réglage n’a pas changé.")
        case "scanRuleNow": text("The folder could not be read.", "Le dossier n’a pas pu être lu.")
        default: actionFailed
        }
    }
    func message(for error: any Error) -> String {
        switch error {
        case let refusal as PrivacyRefusal: accessMissing(refusal.access)
        case let failure as VoiceDictationFailure: message(for: failure)
        case let failure as CreateContactFailure: message(for: failure)
        case let failure as ApplePhotosFailure: message(for: failure)
        case let failure as AppUpdate.Failure: message(for: failure)
        default: error.localizedDescription
        }
    }

    private func message(for failure: VoiceDictationFailure) -> String {
        switch failure {
        case .recognizerUnavailable:
            text(
                "Local speech recognizer is currently unavailable on this Mac.",
                "Le moteur vocal local n’est pas disponible sur ce Mac pour le moment."
            )
        case .languageNotInstalled:
            text(
                "On-device offline speech model is not installed for this language in macOS System Settings > Keyboard > Dictation.",
                "Le modèle vocal hors-ligne n’est pas encore téléchargé pour cette langue dans Réglages Système > Clavier > Dictée."
            )
        case .noMicrophone:
            text("No active audio input device detected.", "Aucun microphone actif détecté sur ce Mac.")
        }
    }

    private func message(for failure: ApplePhotosFailure) -> String {
        switch failure {
        case .notSaved:
            text("Apple Photos did not keep the photo.", "Apple Photos n’a pas gardé la photo.")
        }
    }

    private func message(for failure: CreateContactFailure) -> String {
        switch failure {
        case .nameMissing:
            text("Please enter at least a first name.", "Saisissez au moins un prénom.")
        case let .notSaved(detail):
            text("Could not create Apple Contact: \(detail)", "Impossible de créer le contact Apple : \(detail)")
        }
    }
}
