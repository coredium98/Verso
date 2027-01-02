import Foundation

/// The texts of the overview of a folder, and of the tools of its list.
extension AppText {
    /// `#` is the number. In French, zero is singular.
    func count(_ number: Int, _ english: (String, String), _ french: (String, String)) -> String {
        let form = isEnglish ? (number == 1 ? english.0 : english.1) : (number < 2 ? french.0 : french.1)
        return form.replacingOccurrences(of: "#", with: number.formatted(.number.locale(locale)))
    }

    // Parts of a folder
    func decade(_ year: Int) -> String { text("\(year)s", "Années \(year)") }
    func gap(_ gap: PhotoGap) -> String {
        switch gap {
        case .impossibleDate: text("Impossible Dates", "Dates impossibles")
        case .missingPeople: text("Without People", "Sans personnes")
        case .missingDate: text("Without a Date", "Sans date")
        case .missingPlace: text("Without a Place", "Sans lieu")
        case .missingStory: text("Without a Caption", "Sans légende")
        }
    }
    var backToOverview: String { text("Back to Overview", "Retour à l’aperçu") }
    var backToOrganization: String { text("Back to Organization", "Retour à l’organisation") }

    // Figures
    var figures: String { text("About These Photos", "Renseignements sur les photos") }
    func figure(_ gap: PhotoGap) -> String {
        switch gap {
        case .missingDate, .impossibleDate: text("Date", "Date")
        case .missingPlace: text("Place", "Lieu")
        case .missingPeople: text("People", "Personnes")
        case .missingStory: text("Caption", "Légende")
        }
    }
    func percent(_ share: Double) -> String {
        share.formatted(.percent.precision(.fractionLength(0)).locale(locale))
    }
    func missing(_ number: Int) -> String {
        number == 0 ? text("Complete", "Complet") : count(number, ("# to complete", "# to complete"), ("# à compléter", "# à compléter"))
    }
    var readingPhotos: String { text("Reading the photos…", "Lecture des photos…") }
    func inboxCount(_ number: Int) -> String {
        count(
            number, ("# photo waits for its folder", "# photos wait for their folder"),
            ("# photo attend son dossier", "# photos attendent leur dossier")
        )
    }
    func stayingCount(_ number: Int) -> String {
        count(
            number, ("# photo stays at the top of the folder", "# photos stay at the top of the folder"),
            ("# photo reste en haut du dossier", "# photos restent en haut du dossier")
        )
    }
    /// The files at the top of a folder that has subfolders. Those that stay there can still go elsewhere.
    @MainActor func inbox(of browser: PhotoBrowser) -> String? {
        if browser.inboxCount > 0 { return inboxCount(browser.inboxCount) }
        return browser.stayingCount > 0 ? stayingCount(browser.stayingCount) : nil
    }
    var sortInbox: String { text("File Them…", "Les classer…") }

    // To do
    var toDo: String { text("To Do", "À faire") }
    var nothingToDo: String { text("Nothing to do here.", "Rien à faire ici.") }
    var lookingAtPhotos: String { text("Verso is looking at the photos…", "Verso regarde les photos…") }
    func showAll(_ number: Int) -> String { text("Show All (\(number))", "Tout afficher (\(number))") }
    var show: String { text("Show", "Afficher") }
    var hide: String { text("Hide", "Masquer") }
    var correct: String { text("Correct…", "Corriger…") }
    var noBackup: String { text("These photos have only one copy", "Ces photos n’ont qu’une seule copie") }
    var noBackupNote: String { text("If this Mac breaks, they are lost. Choose another disk for a second copy.", "Si ce Mac se brise, elles sont perdues. Choisissez un autre disque pour une deuxième copie.") }
    var hasOtherCopy: String { text("I Already Have a Copy", "J’ai déjà une copie") }
    var look: String { text("Look", "Rechercher") }

    func impossibleDates(_ number: Int) -> String {
        count(
            number,
            (
                "# photo is dated before a birth, after a death or in the future.",
                "# photos are dated before a birth, after a death or in the future."
            ),
            (
                "# photo est datée avant une naissance, après un décès ou dans le futur.",
                "# photos sont datées avant une naissance, après un décès ou dans le futur."
            )
        )
    }

    // Printed dates
    var printedDates: String { text("Printed Dates", "Dates imprimées") }
    func printedDatesDetail(_ photos: Int, folders: Int) -> String {
        count(photos, ("# photo to date", "# photos to date"), ("# photo à dater", "# photos à dater")) + " "
            + count(
                folders, ("with one answer.", "with one answer for each of # folders."),
                ("avec une seule réponse.", "avec une réponse pour chacun des # dossiers.")
            )
    }
    var printedDatesQuestion: String {
        text(
            "Can the dates printed on these photos be trusted? One answer serves the whole folder.",
            "Peut-on se fier aux dates imprimées sur ces photos ? Une seule réponse sert à tout le dossier."
        )
    }
    var thisFolder: String { text("This Folder", "Ce dossier") }
    var trustDates: String { text("Yes, Check Them…", "Oui, les vérifier…") }
    var hideDates: String { text("No, Hide Them", "Non, les masquer") }
    var datesOneByOne: String { text("One by One", "Une par une") }
    var seeDates: String { text("Check the Dates…", "Vérifier les dates…") }
    func doubtfulDates(_ number: Int) -> String {
        count(number, ("# date looks doubtful", "# dates look doubtful"), ("# date semble douteuse", "# dates semblent douteuses"))
    }
    func hiddenDates(_ folder: String, _ number: Int) -> String {
        folder + text(": ", " : ") + count(
            number, ("# printed date is hidden", "# printed dates are hidden"),
            ("# date imprimée est masquée", "# dates imprimées sont masquées")
        )
    }
    func datesAlone(_ folder: String, _ number: Int) -> String {
        folder + text(": ", " : ") + count(
            number, ("# printed date to check by itself", "# printed dates to check one by one"),
            ("# date imprimée à vérifier à part", "# dates imprimées à vérifier une par une")
        )
    }
    var changeAnswer: String { text("Change", "Changer") }
    func printedDates(of folder: String) -> String { text("Printed Dates: \(folder)", "Dates imprimées : \(folder)") }
    var printedDatesHint: String {
        text(
            "Doubtful dates come first and are not selected. Click a photo to leave it out. A photo that already has a date does not change.",
            "Les dates douteuses sont en premier et ne sont pas cochées. Cliquez sur une photo pour la laisser de côté. Une photo qui a déjà une date ne change pas."
        )
    }
    func orderQuestion(_ printed: String) -> String {
        text("In this folder, \(quoted(printed)) means:", "Dans ce dossier, \(quoted(printed)) veut dire :")
    }
    func either(_ values: [String]) -> String { values.formatted(.list(type: .or).locale(locale)) }
    func doubt(_ doubt: PrintedDatesFolder.Doubt) -> String {
        let (name, year) = (doubt.name ?? "", doubt.year.map(String.init) ?? "")
        return switch doubt.kind {
        case .twoReadings: text("The day and the month can be exchanged.", "Le jour et le mois peuvent être inversés.")
        case .alone: text("Far from the other dates of the folder.", "Loin des autres dates du dossier.")
        case .beforeBirth: text("Before \(name) was born (\(year)).", "Avant la naissance de \(name) (\(year)).")
        case .afterDeath: text("After \(name) died (\(year)).", "Après le décès de \(name) (\(year)).")
        }
    }
    func datePhotos(_ number: Int) -> String {
        count(number, ("Date # Photo", "Date # Photos"), ("Dater # photo", "Dater # photos"))
    }
    func datedAsPrinted(_ number: Int) -> String {
        count(
            number, ("# photo received its printed date.", "# photos received their printed date."),
            ("# photo a reçu sa date imprimée.", "# photos ont reçu leur date imprimée.")
        )
    }

    // Photos to date or to locate first
    func keyPhotos(_ number: Int) -> String {
        count(
            number, ("Start with This Photo", "Start with These # Photos"),
            ("Commencez par cette photo", "Commencez par ces # photos")
        )
    }
    func keyPhotosDetail(_ number: Int) -> String {
        count(
            number, ("One answer can serve the same event (# photo).", "One answer can serve the same event (# photos in all)."),
            ("Une réponse peut servir au même événement (# photo).", "Une réponse peut servir au même événement (# photos en tout).")
        )
    }
    func keyPhotoReason(_ key: KeyPhoto) -> String {
        let others = key.event.filePaths.count - 1
        let photos = count(others, ("# other photo", "# other photos"), ("# autre photo", "# autres photos"))
        let can = text("can", others < 2 ? "peut" : "peuvent")
        return switch (key.missesDate, key.missesPlace) {
        case (true, true):
            text("If you date or locate this one, \(photos) \(can) receive your answer.",
                 "Si vous datez ou situez celle-ci, \(photos) \(can) recevoir votre réponse.")
        case (true, false):
            text("If you date this one, \(photos) \(can) receive the date.",
                 "Si vous datez celle-ci, \(photos) \(can) recevoir la date.")
        default:
            text("If you locate this one, \(photos) \(can) receive the place.",
                 "Si vous situez celle-ci, \(photos) \(can) recevoir le lieu.")
        }
    }
    var otherPhotosHint: String {
        text("Click another photo if it tells you more.", "Cliquez sur une autre photo si elle vous en dit plus.")
    }
    var saveAndContinue: String { text("Save and Continue", "Enregistrer et continuer") }
    var iDoNotKnow: String { text("I Don’t Know", "Je ne sais pas") }
    var keyPhotoSaved: String { text("Photo saved.", "Photo enregistrée.") }

    // Events
    var sameEvents: String { text("Same Event", "Même événement") }
    func sameEventsDetail(_ groups: Int, photos: Int) -> String {
        count(groups, ("# group of photos to check", "# groups of photos to check"), ("# groupe de photos à vérifier", "# groupes de photos à vérifier"))
            + " (\(photoCount(photos)))."
    }
    var sameEventsNote: String {
        text(
            "These photos seem to come from the same moment. Check them, then give them an album, a date and a place.",
            "Ces photos semblent venir du même moment. Vérifiez-les, puis donnez-leur un album, une date et un lieu."
        )
    }
    func clues(_ clues: [PhotoEvent.Clue]) -> String {
        let names = clues.map { clue in
            switch clue {
            case .scene: text("same scene", "même décor")
            case .clothes: text("same clothes", "mêmes vêtements")
            case .print: text("same paper", "même papier")
            case .date: text("same day", "même jour")
            case .neighbors: text("side by side in the folder", "côte à côte dans le dossier")
            }
        }.joined(separator: ", ")
        return names.prefix(1).uppercased() + names.dropFirst()
    }
    var groupPhotos: String { text("Check and Group…", "Vérifier et regrouper…") }
    var completeEvent: String { text("Check and Complete…", "Vérifier et compléter…") }
    func confirmedEvent(_ missing: Int) -> String {
        count(
            missing, ("Confirmed event · # photo without a place", "Confirmed event · # photos without a place"),
            ("Événement confirmé · # photo sans lieu", "Événement confirmé · # photos sans lieu")
        )
    }
    var sameEventQuestion: String { text("Are these photos from the same event?", "Ces photos viennent-elles du même événement ?") }
    var sameEventHint: String {
        text("Click a photo to take it out of the group. The files do not move.", "Cliquez sur une photo pour la retirer du groupe. Les fichiers ne bougent pas.")
    }
    var completeEventTitle: String { text("Complete this Event", "Compléter cet événement") }
    var completeEventHint: String {
        text(
            "You already confirmed this event, and a place is known since. Click a photo to leave it as it is.",
            "Vous avez déjà confirmé cet événement, et un lieu est connu depuis. Cliquez sur une photo pour la laisser comme elle est."
        )
    }
    var createAnAlbum: String { text("Create an album", "Créer un album") }
    func giveDate(_ date: String, _ number: Int) -> String {
        count(
            number, ("Give the date \(quoted(date)) to the photo that has none", "Give the date \(quoted(date)) to the # photos that have none"),
            ("Donner la date \(quoted(date)) à la photo qui n’en a pas", "Donner la date \(quoted(date)) aux # photos qui n’en ont pas")
        )
    }
    func placeToGive(_ number: Int) -> String {
        count(
            number, ("Place for the photo that has none", "Place for the # photos that have none"),
            ("Lieu de la photo qui n’en a pas", "Lieu des # photos qui n’en ont pas")
        )
    }
    var placesDiffer: String { text("These photos have different places: the choice is yours.", "Ces photos ont des lieux différents : c’est à vous de choisir.") }
    var noPlaceToAdd: String { text("Do not add a place", "Ne pas ajouter de lieu") }
    var notSameEvent: String { text("Not the Same Event", "Pas le même événement") }
    func groupPhotos(_ number: Int) -> String { text("Group \(number) Photos", "Regrouper \(number) photos") }
    var giveThisPlace: String { text("Give this Place", "Donner ce lieu") }
    func photosCompleted(_ number: Int) -> String {
        count(number, ("# photo completed.", "# photos completed."), ("# photo complétée.", "# photos complétées."))
    }
    func albumCreated(_ name: String, photos: Int, completed: Int) -> String {
        let created = text("Album \(quoted(name)) created with \(photoCount(photos)).", "Album \(quoted(name)) créé avec \(photoCount(photos)).")
        return completed > 0 ? "\(created) \(photosCompleted(completed))" : created
    }

    // Faces and births
    func facesDetail(_ groups: Int, photos: Int) -> String {
        count(groups, ("# group of faces", "# groups of faces"), ("# groupe de visages", "# groupes de visages"))
            + text(" in ", " sur ") + photoCount(photos) + "."
    }
    var births: String { text("Birth Years", "Années de naissance") }
    func birthsFound(_ number: Int) -> String {
        count(
            number, ("# year found in your contacts, to confirm.", "# years found in your contacts, to confirm."),
            ("# année trouvée dans vos contacts, à confirmer.", "# années trouvées dans vos contacts, à confirmer.")
        )
    }
    func birthsMissing(_ number: Int) -> String {
        count(number, ("# person without a birth year.", "# people without a birth year."), ("# personne sans année de naissance.", "# personnes sans année de naissance."))
    }
    var birthsNote: String {
        text(
            "They help to date photos. Verso takes them from your contacts, and only asks for those it does not find.",
            "Elles aident à dater les photos. Verso les prend dans vos contacts, et demande seulement celles qu’il ne trouve pas."
        )
    }
    var chooseContact: String { text("Choose Contact…", "Choisir le contact…") }
    func whoInContacts(_ name: String) -> String {
        text("Under which name is “\(name)” in your contacts?", "Sous quel nom « \(name) » est dans vos contacts ?")
    }
    var contactName: String { text("Name in Contacts", "Nom dans Contacts") }
    func contactWithoutYear(_ contact: String) -> String {
        text(
            "The contact “\(contact)” does not give a birth year. Write it here, or add it in Contacts.",
            "Le contact « \(contact) » n’indique pas l’année de naissance. Écrivez-la ici, ou ajoutez-la dans Contacts."
        )
    }
    var checkBirths: String { text("Check…", "Vérifier…") }
    var birthsHint: String {
        text("Verso keeps only the year. A line to check is not selected.", "Verso retient seulement l’année. Une ligne à vérifier n’est pas cochée.")
    }
    var severalContacts: String { text("Several contacts have this name. Choose the year:", "Plusieurs contacts portent ce nom. Choisissez l’année :") }
    func olderPhoto(_ year: Int) -> String {
        text("A photo of this person is dated \(year), before this birth.", "Une photo de cette personne est datée de \(year), avant cette naissance.")
    }
    func confirmBirths(_ number: Int) -> String {
        count(number, ("Confirm # Year", "Confirm # Years"), ("Confirmer # année", "Confirmer # années"))
    }
    func birthsConfirmed(_ number: Int) -> String {
        count(number, ("# birth year confirmed.", "# birth years confirmed."), ("# année de naissance confirmée.", "# années de naissance confirmées."))
    }
    var askContacts: String {
        text("Verso can look for these years in the Contacts app, or you can write them here.", "Verso peut chercher ces années dans l’app Contacts, ou vous pouvez les écrire ici.")
    }
    var noContactTells: String {
        text("No contact gives the year of these people. Write it here if you know it.", "Aucun contact ne donne l’année de ces personnes. Écrivez-la ici si vous la connaissez.")
    }
    func othersAfter(_ number: Int) -> String {
        count(number, ("And # more after these.", "And # more after these."), ("Et # autre ensuite.", "Et # autres ensuite."))
    }

    // Suggestions
    var suggestions: String { text("Suggestions", "Suggestions") }
    func suggestionsDetail(_ photos: Int) -> String {
        text("Dates, places and captions proposed for \(photoCount(photos)).", "Dates, lieux et légendes proposés pour \(photoCount(photos)).")
    }
    var suggestionsNote: String {
        text("Verso finds them on this Mac. Nothing is written before your answer, and you can undo.", "Verso les trouve sur ce Mac. Rien n’est écrit avant votre réponse, et vous pouvez annuler.")
    }
    func applySafe(_ number: Int) -> String {
        count(number, ("Accept the Safest One", "Accept the # Safest"), ("Accepter la plus sûre", "Accepter les # plus sûres"))
    }
    func safeFaces(_ number: Int) -> String {
        count(
            number, ("Including # face of someone who already has a name.", "Including # faces of people who already have a name."),
            ("Dont # visage d’une personne déjà nommée.", "Dont # visages de personnes déjà nommées.")
        )
    }
    func suggestionsApplied(_ number: Int) -> String {
        count(number, ("Suggestions accepted for # photo.", "Suggestions accepted for # photos."), ("Suggestions acceptées pour # photo.", "Suggestions acceptées pour # photos."))
    }
    func accept(_ number: Int) -> String {
        count(number, ("Write in # Photo", "Write in # Photos"), ("Inscrire dans # photo", "Inscrire dans # photos"))
    }
    func sameRoll(_ roll: String, as photo: String) -> String {
        text("Same roll (\(roll)) as \(photo)", "Même rouleau (\(roll)) que \(photo)")
    }
    func groupTitle(_ group: FolderTodo.DateGroup) -> String {
        group.otherRoll.map { "\(group.title) · " + text("Roll \($0)", "Rouleau \($0)") } ?? group.title
    }
    func sure(_ percent: Int) -> String { text("\(percent)% sure", "sûr à \(percent) %") }
    var captions: String { text("Captions", "Légendes") }
    func more(_ number: Int) -> String { count(number, ("And # more.", "And # more."), ("Et # autre.", "Et # autres.")) }

    // Pictures to correct
    var retouches: String { text("Pictures to Correct", "Images à corriger") }
    func retouchesDetail(_ photos: Int) -> String {
        count(photos, ("# photo to turn, or with faded colors.", "# photos to turn, or with faded colors."), ("# photo à tourner ou aux couleurs passées.", "# photos à tourner ou aux couleurs passées."))
    }
    func cameraNames(_ photos: Int) -> String {
        count(photos, ("# Photo Has the Name of a Camera", "# Photos Have the Name of a Camera"), ("# photo a un nom d’appareil", "# photos ont un nom d’appareil"))
    }
    var cameraNamesDetail: String { text("The name of the folder can replace it.", "Le nom du dossier peut le remplacer.") }
    func renamePhotos(_ number: Int) -> String { count(number, ("Rename # Photo", "Rename # Photos"), ("Renommer # photo", "Renommer # photos")) }
    var keepTheseNames: String { text("Keep These Names", "Garder ces noms") }
    func turn(_ degrees: Int) -> String {
        switch degrees {
        case 90: text("To turn right", "À tourner vers la droite")
        case 270, -90: text("To turn left", "À tourner vers la gauche")
        default: text("Upside down", "À l’envers")
        }
    }
    func rotatePhotos(_ number: Int) -> String { count(number, ("Turn # Photo", "Turn # Photos"), ("Tourner # photo", "Tourner # photos")) }
    func cast(_ cast: String) -> String {
        switch cast {
        case "warm_yellow": text("Yellowed colors", "Couleurs jaunies")
        case "magenta": text("Faded colors", "Couleurs passées")
        default: text("Faded colors", "Couleurs passées")
        }
    }
    var copiesNote: String { text("Verso makes copies. The originals do not change.", "Verso crée des copies. Les originaux ne changent pas.") }
    func restoreCopies(_ number: Int) -> String {
        count(number, ("Make # Restored Copy", "Make # Restored Copies"), ("Créer # copie restaurée", "Créer # copies restaurées"))
    }
    func copiesRestored(_ number: Int) -> String {
        count(number, ("# restored copy created.", "# restored copies created."), ("# copie restaurée créée.", "# copies restaurées créées."))
    }
    func restoring(_ done: Int, of all: Int) -> String { text("\(done) of \(all) copies", "\(done) copies sur \(all)") }

    // Explore
    var findFaces: String { text("Look for More Faces", "Rechercher d’autres visages") }
    var nobodyYet: String {
        text("Nobody has a name yet. Answer \(quoted(whoIsIt)) above, or name the faces of a photo.", "Personne n’a encore de nom. Répondez à \(quoted(whoIsIt)) plus haut, ou nommez les visages d’une photo.")
    }
    var dates: String { text("Dates", "Dates") }
    var byYear: String { text("Years", "Années") }
    var byDecade: String { text("Decades", "Décennies") }
    var noDatesYet: String { text("No photo has a date yet.", "Aucune photo n’a encore de date.") }
    var places: String { text("Places", "Lieux") }
    var noPlacesYet: String { text("No photo has a place yet.", "Aucune photo n’a encore de lieu.") }
    var map: String { text("Map", "Carte") }
    var enlargeMap: String { text("Enlarge the Map", "Agrandir la carte") }
    var done: String { text("Done", "Terminé") }
    var noMap: String {
        text("The map needs an internet connection.", "La carte a besoin d’une connexion Internet.")
    }
    var tryAgain: String { text("Try Again", "Réessayer") }
    var mapNote: String {
        text(
            "Map from Apple Maps. Apple receives the region it shows, never your photos.",
            "Carte de Plans, d’Apple. Apple reçoit la région affichée, jamais vos photos."
        )
    }
    var duplicates: String { text("Pictures That Look the Same", "Images qui se ressemblent") }
    var bestOriginal: String { text("Best original", "Meilleur original") }
    func details(of photo: DuplicateGroup.Member) -> String {
        let size = photo.pixelWidth.flatMap { width in photo.pixelHeight.map { "\(width) × \($0)" } }
        let bytes = photo.fileSizeBytes.formatted(.byteCount(style: .file).locale(locale))
        return [photo.relativeFolder.isEmpty ? nil : photo.relativeFolder, size, bytes, photo.isSharpest ? sharpest : nil]
            .compactMap { $0 }.joined(separator: " · ")
    }
    var keepAll: String { text("Keep All", "Tout garder") }
    var mergeCopies: String { text("Merge…", "Fusionner…") }
    func mergeAll(_ groups: Int) -> String { text("Merge All \(groups) Groups…", "Fusionner les \(groups) groupes…") }
    var mergeTitle: String { text("Merge These Photos?", "Fusionner ces photos ?") }
    var mergeNote: String {
        text(
            "The best photo stays and receives what the others say. The others go to the Trash. You can undo it.",
            "La meilleure photo reste et reçoit ce que disent les autres. Les autres vont à la corbeille. Vous pourrez l’annuler."
        )
    }
    var merge: String { text("Merge", "Fusionner") }
    func mergeGroups(_ count: Int) -> String {
        self.count(count, ("Merge # Group", "Merge # Groups"), ("Fusionner # groupe", "Fusionner # groupes"))
    }
    func mergeGroup(_ name: String) -> String { text("Merge the group of \(name)", "Fusionner le groupe de \(name)") }
    var merging: String { text("Merging…", "Fusion en cours…") }
    func mergedNotice(_ photos: Int) -> String {
        count(
            photos, ("Merged. # photo moved to the Trash.", "Merged. # photos moved to the Trash."),
            ("Fusion faite. # photo mise à la corbeille.", "Fusion faite. # photos mises à la corbeille.")
        )
    }
    func keep(_ name: String) -> String { text("Keep \(name)", "Garder \(name)") }
    func written(_ detail: WrittenDetail) -> String {
        switch detail.kind {
        case .date: day(detail.text)
        case .stars: count(Int(detail.text) ?? 0, ("# star", "# stars"), ("# étoile", "# étoiles"))
        case .voice: text("the voice of \(detail.text)", "la voix de \(detail.text)")
        case .place, .person, .caption: detail.text
        }
    }
    func list(_ details: [WrittenDetail]) -> String { details.map(written).joined(separator: " · ") }
    func receives(_ details: [WrittenDetail]) -> String {
        text("It receives: \(list(details))", "Elle reçoit : \(list(details))")
    }
    var nothingToReceive: String { text("It already says everything.", "Elle dit déjà tout.") }
    var mayDiffer: String {
        text(
            "These may be different photos. Look before you merge.",
            "Ce sont peut-être des photos différentes. Regardez bien avant de fusionner."
        )
    }
    var whichDate: String { text("Which date is right?", "Quelle date est la bonne ?") }
    var whichPlace: String { text("Which place is right?", "Quel lieu est le bon ?") }
    func cannotStay(_ details: [WrittenDetail]) -> String {
        text(
            "Cannot stay, and goes to the Trash: \(list(details))",
            "Ne peut pas rester et part à la corbeille : \(list(details))"
        )
    }
    func copiesNotRead(_ names: [String]) -> String {
        let names = names.joined(separator: ", ")
        return text(
            "Verso cannot read what is written in \(names). This group stays as it is.",
            "Verso ne peut pas lire ce qui est écrit dans \(names). Ce groupe reste comme il est."
        )
    }
    var sharpest: String { text("the sharpest", "la plus nette") }
    var exactCopy: String {
        text("Exact copy: the picture is the same, point for point.", "Copie exacte : l’image est la même, point par point.")
    }
    func enlarge(_ name: String) -> String { text("Enlarge \(name)", "Agrandir \(name)") }

    // PDF album
    var makeBook: String { text("PDF Book…", "Livre PDF…") }
    var bookTitle: String { text("PDF Book", "Livre PDF") }
    var bookNote: String {
        text("One file to print or to share, with the date, the place, the people and the caption of each photo.", "Un fichier à imprimer ou à partager, avec la date, le lieu, les personnes et la légende de chaque photo.")
    }
    var bookName: String { text("Title", "Titre") }
    var bookSubtitle: String { text("Subtitle", "Sous-titre") }
    var bookLayout: String { text("Photos per Page", "Photos par page") }
    var bookOne: String { text("One", "Une") }
    var bookTwo: String { text("Two", "Deux") }
    var bookMosaic: String { text("Three or four", "Trois ou quatre") }
    var bookStyle: String { text("Paper", "Papier") }
    var bookWhite: String { text("White", "Blanc") }
    var bookLinen: String { text("Ivory", "Ivoire") }
    var bookDark: String { text("Black", "Noir") }
    var bookSorted: String { text("In the order of the dates", "Dans l’ordre des dates") }
    var createPDF: String { text("Create…", "Créer…") }
    var creatingPDF: String { text("Creating the PDF…", "Création du PDF…") }
    func bookCreated(_ photos: Int) -> String { text("PDF book created with \(photoCount(photos)).", "Livre PDF créé avec \(photoCount(photos)).") }
}
