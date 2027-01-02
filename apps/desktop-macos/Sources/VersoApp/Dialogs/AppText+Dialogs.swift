import Foundation
import VersoMetadata

/// The texts of the sheets, and of what a person does with a folder or with photos.
extension AppText {
    private func number(_ value: Int) -> String { value.formatted(.number.locale(locale)) }

    // Every sheet
    func becomes(_ before: String, _ after: String) -> String {
        text("\(before) becomes \(after)", "\(before) devient \(after)")
    }
    var save: String { text("Save", "Enregistrer") }
    var savingPhoto: String { text("Saving…", "Enregistrement…") }
    var saveCopy: String { text("Save a Copy", "Enregistrer une copie") }
    var savingCopy: String { text("Saving the copy…", "Enregistrement de la copie…") }
    var renamingFiles: String { text("Renaming…", "Changement des noms…") }
    var before: String { text("Before", "Avant") }
    var after: String { text("After", "Après") }

    // Folders and albums
    func title(of action: FolderAction, for item: SidebarFolder) -> String {
        switch action {
        case .scan: scan
        case .trimSpaces: cleanSpaces
        case .capitalizeFolders: text("Capitalize Subfolders…", "Majuscule aux sous-dossiers…")
        case .numberExisting: numberFiles
        case .copyPath: copyPath
        case .reveal: revealInFinder
        case .numberNew:
            item.numbersNewPhotos
                ? text("Stop Numbering New Photos", "Ne plus numéroter les nouvelles photos")
                : text("Number New Photos", "Numéroter les nouvelles photos")
        case .remove: text("Remove from Verso", "Retirer de Verso")
        case .renameAlbum: text("Rename Album", "Renommer l’album")
        case .removeAlbum: text("Delete Album", "Supprimer l’album")
        }
    }
    var album: String { text("Album", "Album") }
    var smartAlbum: String { text("Smart Album", "Album intelligent") }
    var welcome: String { text("Welcome to Verso", "Bienvenue dans Verso") }
    var welcomeNote: String {
        text(
            "Choose the folder that holds your photos. They stay where they are, and nothing changes without you.",
            "Choisissez le dossier où sont vos photos. Elles restent où elles sont, et rien ne change sans vous."
        )
    }
    var chooseFolder: String { text("Choose a Folder…", "Choisir un dossier…") }
    var scanned: String { text("The folder is up to date.", "Le dossier est à jour.") }
    func renamedFiles(_ files: Int) -> String {
        count(files, ("# file has a new name.", "# files have a new name."), ("# fichier a un nouveau nom.", "# fichiers ont un nouveau nom."))
    }
    func movedFiles(_ files: Int) -> String {
        count(files, ("# file moved.", "# files moved."), ("# fichier déplacé.", "# fichiers déplacés."))
    }
    var pathCopied: String { text("Path copied.", "Chemin copié.") }
    func folderRemoved(_ name: String) -> String {
        text("“\(name)” left Verso. Its photos did not change.", "« \(name) » n’est plus dans Verso. Ses photos n’ont pas changé.")
    }
    func albumRemoved(_ name: String) -> String {
        text("The album “\(name)” is gone. Its photos stay in their folders.", "L’album « \(name) » est supprimé. Ses photos restent dans leurs dossiers.")
    }
    var nothingToUndo: String { text("Nothing to undo.", "Rien à annuler.") }
    var undone: String { text("Last action undone.", "Dernière action annulée.") }
    var nothingToRedo: String { text("Nothing to do again.", "Rien à rétablir.") }
    var redone: String { text("Last action done again.", "Dernière action rétablie.") }
    func redone(_ photos: Int) -> String {
        count(
            photos, ("Changes made again in # photo.", "Changes made again in # photos."),
            ("Modifications rétablies dans # photo.", "Modifications rétablies dans # photos.")
        )
    }
    func undone(_ photos: Int) -> String {
        count(
            photos, ("Changes undone in # photo.", "Changes undone in # photos."),
            ("Modifications annulées dans # photo.", "Modifications annulées dans # photos.")
        )
    }

    // Photos
    func addTitle(_ photos: Int) -> String {
        count(photos, ("Add # Photo to an Album", "Add # Photos to an Album"), ("Ajouter # photo à un album", "Ajouter # photos à un album"))
    }
    var albumPrompt: String { text("Find or name an album", "Rechercher ou nommer un album") }
    func newAlbum(_ name: String) -> String { text("New album “\(name)”", "Nouvel album « \(name) »") }
    func addedNotice(_ photos: Int, _ album: String) -> String {
        count(
            photos, ("# photo added to “\(album)”.", "# photos added to “\(album)”."),
            ("# photo ajoutée à « \(album) ».", "# photos ajoutées à « \(album) ».")
        )
    }
    func takenOutNotice(_ photos: Int) -> String {
        count(
            photos, ("# photo removed from the album. Its file did not move.", "# photos removed from the album. Their files did not move."),
            ("# photo retirée de l’album. Son fichier n’a pas bougé.", "# photos retirées de l’album. Leurs fichiers n’ont pas bougé.")
        )
    }
    func moveTitle(_ photos: Int) -> String {
        count(photos, ("Move # Photo", "Move # Photos"), ("Déplacer # photo", "Déplacer # photos"))
    }
    var folderPrompt: String { text("Find or name a folder", "Rechercher ou nommer un dossier") }
    func newFolder(_ name: String) -> String { text("New folder “\(name)”", "Nouveau dossier « \(name) »") }
    var move: String { text("Move", "Déplacer") }
    var createAndMove: String { text("Create and Move", "Créer et déplacer") }
    func alreadyIn(_ place: String) -> String { text("Already in “\(place)”.", "Déjà dans « \(place) ».") }
    /// Videos, and the photos that are only in iCloud.
    func leftOut(_ files: [MediaMetadataSummary]) -> String? {
        let away = files.filter { $0.mediaKind == .photo }.count
        let videos = files.count - away
        let parts = [
            videos == 0 ? nil : count(
                videos, ("# video is left out.", "# videos are left out."),
                ("# vidéo est laissée de côté.", "# vidéos sont laissées de côté.")
            ),
            away == 0 ? nil : count(
                away, ("# photo is still in iCloud. Open it in the Finder first.", "# photos are still in iCloud. Open them in the Finder first."),
                ("# photo est encore dans iCloud. Ouvrez-la d’abord dans le Finder.", "# photos sont encore dans iCloud. Ouvrez-les d’abord dans le Finder.")
            ),
        ].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }
    func movedNotice(_ photos: Int, _ folder: String) -> String {
        count(
            photos, ("# photo moved to “\(folder)”.", "# photos moved to “\(folder)”."),
            ("# photo déplacée vers « \(folder) ».", "# photos déplacées vers « \(folder) ».")
        )
    }
    func trashedNotice(_ photos: Int) -> String {
        count(photos, ("# photo moved to the Trash.", "# photos moved to the Trash."), ("# photo mise à la corbeille.", "# photos mises à la corbeille."))
    }
    func renameTitle(_ name: String) -> String { text("Rename “\(name)”", "Renommer « \(name) »") }
    var rename: String { text("Rename", "Renommer") }
    var photoRenamed: String { text("Photo renamed.", "Photo renommée.") }
    func copySaved(_ name: String) -> String { text("Copy saved: \(name)", "Copie enregistrée : \(name)") }
    func applePhotosTitle(_ photos: Int) -> String {
        count(
            photos, ("Send # Photo to Apple Photos", "Send # Photos to Apple Photos"),
            ("Envoyer # photo vers Apple Photos", "Envoyer # photos vers Apple Photos")
        )
    }
    var applePhotosAlbum: String { text("Album (optional)", "Album (facultatif)") }
    var applePhotosNote: String {
        text(
            "Apple Photos gets a copy with its date, its place and its favorite. From macOS 27, it also gets the caption, the stars, and the names of the people as keywords. A photo that was already sent is updated, not added twice.",
            "Apple Photos reçoit une copie avec sa date, son lieu et son favori. À partir de macOS 27, il reçoit aussi la légende, les étoiles, et les noms des personnes comme mots-clés. Une photo déjà envoyée est mise à jour, pas ajoutée en double."
        )
    }
    var send: String { text("Send", "Envoyer") }
    func sending(_ photos: Int) -> String {
        count(
            photos, ("Sending # photo to Apple Photos…", "Sending # photos to Apple Photos…"),
            ("Envoi de # photo vers Apple Photos…", "Envoi de # photos vers Apple Photos…")
        )
    }
    func sent(added: Int, updated: Int) -> String {
        let new = count(added, ("# added", "# added"), ("# ajoutée", "# ajoutées"))
        let changed = count(updated, ("# updated", "# updated"), ("# mise à jour", "# mises à jour"))
        return text("Apple Photos: \(new), \(changed).", "Apple Photos : \(new), \(changed).")
    }
    func notSent(_ photos: Int, _ reason: String) -> String {
        count(
            photos, ("Apple Photos refused # photo. \(reason)", "Apple Photos refused # photos. \(reason)"),
            ("Apple Photos a refusé # photo. \(reason)", "Apple Photos a refusé # photos. \(reason)")
        )
    }

    var searchFirst: String { text("Write what the album must look for, then choose New Smart Album again.", "Écrivez ce que l’album doit rechercher, puis choisissez de nouveau Nouvel album intelligent.") }

    // Updates
    func updateAvailable(_ version: String) -> String { text("Verso \(version) is available.", "Verso \(version) est disponible.") }
    func updateNote(_ current: String) -> String {
        text("This Mac has version \(current).", "Ce Mac a la version \(current).")
    }
    var download: String { text("Download", "Télécharger") }
    var later: String { text("Later", "Plus tard") }
    var skipVersion: String { text("Skip This Version", "Ignorer cette version") }
    func updateTo(_ version: String) -> String { text("Update to Verso \(version)…", "Passer à Verso \(version)…") }
    var close: String { text("Close", "Fermer") }
    var updateWindow: String { text("Verso Update", "Mise à jour de Verso") }
    var updateVerso: String { text("Update Verso…", "Mettre à jour Verso…") }
    var update: String { text("Update", "Mettre à jour") }
    var updateReopens: String {
        text(
            "Verso reopens by itself. Your photos and your settings stay as they are.",
            "Verso se rouvre tout seul. Vos photos et vos réglages restent tels quels."
        )
    }
    var updateByHand: String {
        text(
            "From where it is, Verso cannot replace itself: your browser downloads it, and the next step tells you what to do.",
            "Là où il est, Verso ne peut pas se remplacer lui-même : votre navigateur le télécharge, et l’étape suivante dit quoi faire."
        )
    }
    func downloadingVersion(_ version: String) -> String {
        text("Downloading Verso \(version)…", "Téléchargement de Verso \(version)…")
    }
    func downloaded(_ part: Int, of size: Int) -> String {
        let style = ByteCountFormatStyle(style: .file, locale: locale)
        return text("\(part.formatted(style)) of \(size.formatted(style))", "\(part.formatted(style)) sur \(size.formatted(style))")
    }
    func installingVersion(_ version: String) -> String {
        text("Installing Verso \(version)…", "Installation de Verso \(version)…")
    }
    func updateReady(_ version: String) -> String { text("Verso \(version) is ready.", "Verso \(version) est prêt.") }
    var updateReadyNote: String {
        text("Finish what you are doing, then restart Verso.", "Finissez ce que vous faites, puis redémarrez Verso.")
    }
    var restart: String { text("Restart Verso", "Redémarrer Verso") }
    var updateFailed: String { text("Verso was not updated.", "Verso n’a pas été mis à jour.") }
    var downloadWithBrowser: String { text("Download with the Browser", "Télécharger avec le navigateur") }
    func message(for failure: AppUpdate.Failure) -> String {
        switch failure {
        case .damaged:
            text("The download is damaged. Nothing was changed.", "Le téléchargement est abîmé. Rien n’a été changé.")
        case let .needsNewerMac(version):
            text("This version needs macOS \(version) or later.", "Cette version demande macOS \(version) ou plus récent.")
        case .cannotReplace:
            text("macOS did not let Verso replace itself.", "macOS n’a pas laissé Verso se remplacer.")
        }
    }
    var lookingForUpdates: String { text("Checking for updates…", "Recherche des mises à jour…") }
    var downloadInBrowser: String { text("Your browser is downloading Verso.", "Votre navigateur télécharge Verso.") }
    func installSteps(_ file: String) -> String {
        text(
            """
            1. When the download ends, open “\(file)” in Downloads.
            2. Quit Verso.
            3. Drag Verso onto Applications, and choose Replace.

            Your photos and your settings stay as they are.
            """,
            """
            1. À la fin du téléchargement, ouvrez « \(file) » dans Téléchargements.
            2. Quittez Verso.
            3. Glissez Verso sur Applications, puis choisissez Remplacer.

            Vos photos et vos réglages restent tels quels.
            """
        )
    }
    var downloadNotOpened: String {
        text("Verso could not open your browser. Here is the address:", "Verso n’a pas pu ouvrir votre navigateur. Voici l’adresse :")
    }
    var upToDate: String { text("Verso is up to date.", "Verso est à jour.") }
    var updateUnknown: String { text("Verso could not check for updates.", "Verso n’a pas pu rechercher les mises à jour.") }
    var ok: String { text("OK", "OK") }

    // Cleaning up names
    var alreadyTidy: String { text("Nothing to change: the names are in order.", "Rien à changer : les noms sont en ordre.") }
    func tidyFolder(_ folder: String) -> String { text("Tidy the names in “\(folder)”?", "Mettre de l’ordre dans les noms de « \(folder) » ?") }
    var tidyNote: String {
        text(
            "Choose what Verso changes. You will be able to undo it.",
            "Choisissez ce que Verso change. Vous pourrez l’annuler."
        )
    }
    var tidy: String { text("Change the Names", "Changer les noms") }
    func cleanSpaces(in folder: String) -> String { text("Clean Up Spaces in “\(folder)”", "Nettoyer les espaces dans « \(folder) »") }
    var clean: String { text("Clean Up", "Nettoyer") }
    func spaces(_ kind: FolderTidy.Spaces.Kind, _ files: Int) -> String {
        let place = switch kind {
        case .leading: text("Spaces at the start", "Espaces au début")
        case .trailing: text("Spaces at the end", "Espaces à la fin")
        case .doubleSpaces: text("Double spaces", "Espaces doublés")
        }
        return "\(place) (\(fileCount(files)))"
    }
    private func fileCount(_ files: Int) -> String {
        count(files, ("# file", "# files"), ("# fichier", "# fichiers"))
    }
    func capitalizeFolders(in folder: String) -> String {
        text("Capitalize the Subfolders of “\(folder)”", "Majuscule aux sous-dossiers de « \(folder) »")
    }
    var capitalize: String { text("Capitalize", "Mettre la majuscule") }
    func capitalizedFolders(_ folders: Int) -> String {
        count(
            folders, ("Capitalize # subfolder", "Capitalize # subfolders"),
            ("Mettre la majuscule à # sous-dossier", "Mettre la majuscule à # sous-dossiers")
        )
    }
    func capitalizedFiles(_ files: Int) -> String {
        count(files, ("Capitalize # file", "Capitalize # files"), ("Mettre la majuscule à # fichier", "Mettre la majuscule à # fichiers"))
    }
    func alsoTheirFiles(_ files: Int) -> String {
        text("Also rename their files (\(number(files)))", "Renommer aussi leurs fichiers (\(number(files)))")
    }
    func numberPhotos(in folder: String) -> String { text("Number the Files of “\(folder)”", "Numéroter les fichiers de « \(folder) »") }
    var numberThem: String { text("Number", "Numéroter") }
    func numberedFiles(_ files: Int, folders: Int) -> String {
        let places = count(folders, ("in # folder", "in # folders"), ("dans # dossier", "dans # dossiers"))
        return text("Number \(fileCount(files)) \(places)", "Numéroter \(fileCount(files)) \(places)")
    }

    // Series
    func seriesTitle(_ folder: String) -> String { text("Series of “\(folder)”", "Séries de « \(folder) »") }
    var seriesNote: String {
        text(
            "This subfolder holds photos with several names. Rename one of the series, or give them all the same name.",
            "Ce sous-dossier contient des photos de plusieurs noms. Renommez une des séries, ou donnez le même nom à toutes."
        )
    }
    var seriesToChange: String { text("Photos to rename", "Photos à renommer") }
    var allSeries: String { text("All the series together", "Toutes les séries ensemble") }
    func describe(_ series: NamingRules.Series) -> String {
        "\(series.prefix), \(series.minNumber) – \(series.maxNumber) (\(number(series.fileCount)))"
    }
    var newName: String { text("New name", "Nouveau nom") }
    var combine: String { text("Combine", "Réunir") }
    func filesToRename(_ files: Int) -> String {
        count(
            files, ("# file changes its name", "# files change their names"),
            ("# fichier change de nom", "# fichiers changent de nom")
        )
    }

    // Files at the top of a folder
    func inboxTitle(_ folder: String) -> String { text("Files to Sort in “\(folder)”", "Fichiers à trier dans « \(folder) »") }
    var inboxNote: String {
        text(
            "These files are not in a subfolder. Choose where each group goes.",
            "Ces fichiers ne sont dans aucun sous-dossier. Choisissez où va chaque groupe."
        )
    }
    func fileThem(_ files: Int) -> String {
        files == 0 ? move : text("Move \(fileCount(files))", "Déplacer \(fileCount(files))")
    }
    var movingFiles: String { text("Moving the files…", "Déplacement des fichiers…") }
    func repeated(_ words: String) -> String { text("The names repeat “\(words)”.", "Les noms répètent « \(words) ».") }
    var ignoreIt: String { text("Ignore It", "L’ignorer") }
    var ignoredPrefixes: String { text("Words to ignore at the start of the names", "Mots à ignorer au début des noms") }
    var ignoredPrefix: String { text("Words to ignore", "Mots à ignorer") }
    var ignoredPrefixPrompt: String { text("For example: savefrom__", "Par exemple : savefrom__") }
    var add: String { text("Add", "Ajouter") }
    var stopIgnoring: String { text("Stop Ignoring", "Ne plus ignorer") }
    func inboxGroup(_ name: String, _ files: Int) -> String { "\(name) (\(fileCount(files)))" }
    func examples(_ names: [String]) -> String {
        names.prefix(3).joined(separator: ", ") + (names.count > 3 ? "…" : "")
    }
    var destination: String { text("Move to", "Déplacer vers") }
    var newFolder: String { text("New Subfolder", "Nouveau sous-dossier") }
    var stayHere: String { text("Leave Here", "Laisser ici") }
    func alwaysLeaveHere(_ name: String) -> String {
        text("Always leave “\(name)” here", "Toujours laisser « \(name) » ici")
    }
    func rememberDestination(_ name: String) -> String {
        text("Always send “\(name)” to this subfolder", "Toujours envoyer « \(name) » dans ce sous-dossier")
    }

    // Copies to share
    func exportTitle(_ photos: Int) -> String {
        count(photos, ("Export # Photo", "Export # Photos"), ("Exporter # photo", "Exporter # photos"))
    }
    var exportNote: String {
        text(
            "Verso makes copies with their dates, places, people and captions. The originals do not change.",
            "Verso crée des copies avec leurs dates, lieux, personnes et légendes. Les originaux ne changent pas."
        )
    }
    /// A folder is then chosen.
    var exportCopies: String { text("Export…", "Exporter…") }
    var format: String { text("Format", "Format") }
    func title(_ format: PhotoExportOptions.Format) -> String {
        switch format {
        case .jpeg: text("JPEG (opens everywhere)", "JPEG (s’ouvre partout)")
        case .heic: text("HEIC (smaller files)", "HEIC (fichiers plus petits)")
        case .original: text("Same as the original", "Comme l’original")
        }
    }
    var largestSize: String { text("Size", "Taille") }
    func exportSize(_ side: Int?) -> String {
        guard let side else { return text("Full size", "Taille réelle") }
        return side > 3000
            ? text("Large (\(side) pixels)", "Grande (\(side) pixels)")
            : text("For email (\(side) pixels)", "Pour un courriel (\(side) pixels)")
    }
    var dateFiles: String { text("Give the files the date of the photo", "Donner aux fichiers la date de la photo") }
    var dateFilesNote: String {
        text("The Finder then sorts a photo of 1995 in 1995.", "Le Finder classe alors une photo de 1995 en 1995.")
    }
    func exporting(_ done: Int, of all: Int) -> String {
        text("\(number(done)) of \(photoCount(all))", "\(number(done)) sur \(photoCount(all))")
    }
    func exported(_ photos: Int, _ folder: String) -> String {
        count(
            photos, ("# photo exported to “\(folder)”.", "# photos exported to “\(folder)”."),
            ("# photo exportée dans « \(folder) ».", "# photos exportées dans « \(folder) ».")
        )
    }
    func notExported(_ photos: Int, _ failure: PhotoExportFailure?) -> String {
        let reason = failure.map(message) ?? ""
        return count(
            photos, ("# photo was not exported. \(reason)", "# photos were not exported. \(reason)"),
            ("# photo n’a pas été exportée. \(reason)", "# photos n’ont pas été exportées. \(reason)")
        )
    }
    private func message(for failure: PhotoExportFailure) -> String {
        switch failure {
        case let .missing(name): text("“\(name)” is no longer in its folder.", "« \(name) » n’est plus dans son dossier.")
        case let .unreadable(name): text("“\(name)” cannot be opened.", "« \(name) » ne s’ouvre pas.")
        case let .notWritten(name): text("“\(name)” could not be written.", "« \(name) » n’a pas pu être écrite.")
        case let .other(detail): detail
        }
    }

    // Crop
    func cropTitle(_ photo: String) -> String { text("Crop and Straighten “\(photo)”", "Recadrer et redresser « \(photo) »") }
    var cropNote: String {
        text(
            "Verso saves a copy with the date, the place, the people and the caption. The original does not change.",
            "Verso enregistre une copie avec la date, le lieu, les personnes et la légende. L’original ne change pas."
        )
    }
    var proportions: String { text("Proportions", "Proportions") }
    func title(_ proportions: CropModel.Proportions) -> String {
        switch proportions {
        case .free: text("Free", "Libres")
        case .original: text("Original", "D’origine")
        case .square: text("Square", "Carré")
        case .fourByThree: "4 : 3"
        case .threeByTwo: "3 : 2"
        case .sixteenByNine: "16 : 9"
        }
    }
    var direction: String { text("Direction", "Sens") }
    var landscape: String { text("Landscape", "Paysage") }
    var portrait: String { text("Portrait", "Portrait") }
    var straighten: String { text("Straighten", "Redresser") }
    func degrees(_ angle: Double) -> String {
        "\(angle.formatted(.number.precision(.fractionLength(1)).locale(locale)))°"
    }
    var resetCrop: String { text("Reset", "Rétablir") }
    var cropFrame: String { text("Frame", "Cadre") }
    func cropFrameSize(_ width: Double, _ height: Double) -> String {
        let (wide, high) = (Int((width * 100).rounded()), Int((height * 100).rounded()))
        return text("\(wide)% of the width, \(high)% of the height", "\(wide) % de la largeur, \(high) % de la hauteur")
    }
    var moveLeft: String { text("Move Left", "Déplacer à gauche") }
    var moveRight: String { text("Move Right", "Déplacer à droite") }
    var moveUp: String { text("Move Up", "Déplacer vers le haut") }
    var moveDown: String { text("Move Down", "Déplacer vers le bas") }
    func cropSide(_ across: Int, _ down: Int) -> String {
        switch (across, down) {
        case (0, -1): text("Top edge", "Bord du haut")
        case (0, 1): text("Bottom edge", "Bord du bas")
        case (-1, 0): text("Left edge", "Bord gauche")
        case (1, 0): text("Right edge", "Bord droit")
        case (-1, -1): text("Top left corner", "Coin en haut à gauche")
        case (1, -1): text("Top right corner", "Coin en haut à droite")
        case (-1, 1): text("Bottom left corner", "Coin en bas à gauche")
        default: text("Bottom right corner", "Coin en bas à droite")
        }
    }

    // Colors
    func restoreColorsTitle(_ photo: String) -> String {
        text("Restore the Colors of “\(photo)”", "Restaurer les couleurs de « \(photo) »")
    }
    var restoreColorsNote: String {
        text(
            "Move the line to compare. Verso saves a copy, and the original does not change.",
            "Déplacez la ligne pour comparer. Verso enregistre une copie, et l’original ne change pas."
        )
    }
    var comparison: String { text("Comparison", "Comparaison") }
    var strength: String { text("Strength", "Intensité") }
    var none: String { text("None", "Aucune") }
    var full: String { text("Full", "Complète") }

    // Faces
    func facesTitle(_ photo: String) -> String { text("People in “\(photo)”", "Personnes de « \(photo) »") }
    var facesNote: String {
        text(
            "Click a face, then type its name. Drag a frame to move it, or its corner to resize it.",
            "Cliquez sur un visage, puis tapez son nom. Glissez un cadre pour le déplacer, ou son coin pour l’agrandir."
        )
    }
    var addFace: String { text("Add a Face", "Ajouter un visage") }
    var clickFace: String { text("Click the face on the photo.", "Cliquez sur le visage dans la photo.") }
    var lookForFaces: String { text("Look for Faces", "Rechercher des visages") }
    var noFaceFound: String {
        text("No face found. You can add one.", "Aucun visage trouvé. Vous pouvez en ajouter un.")
    }
    func unnamedFace(_ position: Int) -> String { text("Face \(position)", "Visage \(position)") }
    var faceSize: String { text("Size", "Taille") }
    var removeFace: String { text("Remove This Face", "Retirer ce visage") }
    var discardFaces: String { text("Discard what you changed?", "Abandonner vos modifications ?") }

    // Questions for the family
    func familyTitle(_ photos: Int) -> String {
        count(photos, ("Ask About # Photo", "Ask About # Photos"), ("Demander pour # photo", "Demander pour # photos"))
    }
    var familyNote: String {
        text(
            "Send your photos to someone who can recognize people. Verso then puts the answers in the photos.",
            "Envoyez vos photos à quelqu’un qui peut reconnaître les gens. Verso remet ensuite ses réponses dans les photos."
        )
    }
    var questionPage: String { text("Page to fill in on a screen", "Page à remplir à l’écran") }
    var questionPageNote: String {
        text("Opens in a browser, on a computer or a phone. Works without the internet.", "S’ouvre dans un navigateur, sur ordinateur ou téléphone. Fonctionne sans Internet.")
    }
    var questionPDF: String { text("PDF to print or to fill in", "PDF à imprimer ou à remplir") }
    var questionPDFNote: String { text("With a pencil, or on the screen.", "Au crayon, ou à l’écran.") }
    func tooManyQuestions(_ most: Int) -> String {
        text("Choose \(number(most)) photos at most.", "Choisissez \(number(most)) photos au maximum.")
    }
    func questionParts(_ parts: Int, _ each: Int) -> String {
        text(
            "Verso will make \(parts) questionnaires of \(each) photos at most, so that each one fits in an email.",
            "Verso en fera \(parts) questionnaires de \(each) photos au plus, pour que chacun passe par courriel."
        )
    }
    /// A folder is then chosen.
    var createQuestions: String { text("Create…", "Créer…") }
    var creatingQuestions: String { text("Creating the questionnaire…", "Création du questionnaire…") }
    func questionsReady(_ photos: Int, skipped: Int) -> String {
        let ready = count(
            photos, ("Questionnaire ready with # photo.", "Questionnaire ready with # photos."),
            ("Questionnaire prêt avec # photo.", "Questionnaire prêt avec # photos.")
        )
        guard skipped > 0 else { return ready }
        return ready + " " + count(
            skipped, ("# could not be opened.", "# could not be opened."),
            ("# n’a pas pu être ouverte.", "# n’ont pas pu être ouvertes.")
        )
    }
    var receivedAnswersNote: String {
        text("You check each answer before it goes in the photos.", "Vous vérifiez chaque réponse avant qu’elle aille dans les photos.")
    }
    var receivedAnswers: String { text("Answers you received", "Réponses reçues") }
    var answerFile: String { text("Text file or PDF", "Fichier texte ou PDF") }
    var openAnswerFile: String { text("Open…", "Ouvrir…") }
    var answerMessage: String { text("Message", "Message") }
    var pasteAnswers: String { text("Paste the answers of an email or a message", "Collez les réponses d’un courriel ou d’un message") }
    var readMessage: String { text("Read the Message", "Lire le message") }
    var readingAnswers: String { text("Reading the answers…", "Lecture des réponses…") }
    var paperAnswers: String { text("Answers on paper", "Réponses sur papier") }
    var chooseQuestionnaire: String { text("Choose the Questionnaire", "Choisir le questionnaire") }
    func questionnaire(_ createdAt: String, _ photos: Int, _ code: String) -> String {
        let day = (try? Date(createdAt, strategy: .iso8601))?
            .formatted(.dateTime.day().month(.wide).year().locale(locale)) ?? createdAt
        return "\(day) · \(photoCount(photos)) · \(code)"
    }

    // Answers of the family
    func answers(from name: String) -> String {
        name.isEmpty ? text("Answers of the Family", "Réponses de la famille") : text("Answers from \(name)", "Réponses de \(name)")
    }
    var answersNote: String {
        text("Correct what you want. An empty field changes nothing.", "Corrigez ce que vous voulez. Un champ vide ne change rien.")
    }
    func missingAnswers(_ answers: Int) -> String {
        count(
            answers, ("# answer is about a photo that is not in your folders.", "# answers are about photos that are not in your folders."),
            ("# réponse concerne une photo absente de vos dossiers.", "# réponses concernent des photos absentes de vos dossiers.")
        )
    }
    var otherPeople: String { text("Other people", "Autres personnes") }
    func already(_ current: String) -> String { text("Now: \(current)", "Actuellement : \(current)") }
    func useAnswer(_ answer: String) -> String { text("Replace with “\(answer)”", "Remplacer par « \(answer) »") }
    func addedAfter(_ caption: String) -> String { text("Added after: \(caption)", "S’ajoute après : \(caption)") }
    var dateInStory: String {
        text(
            "Verso does not recognize a date. These words will go in the caption.",
            "Verso ne reconnaît pas de date. Ces mots iront dans la légende."
        )
    }
    func saveAnswers(_ photos: Int) -> String {
        photos == 0 ? save : text("Save (\(number(photos)))", "Enregistrer (\(number(photos)))")
    }
    func answersSaved(_ photos: Int) -> String {
        count(
            photos, ("Answers saved in # photo.", "Answers saved in # photos."),
            ("Réponses enregistrées dans # photo.", "Réponses enregistrées dans # photos.")
        )
    }
    var discardAnswers: String { text("Discard your corrections?", "Abandonner vos corrections ?") }
}
