import Foundation

/// The texts of the panel that describes the chosen photos.
extension AppText {
    private func number(_ count: Int) -> String { count.formatted(.number.locale(locale)) }

    // Chosen photos
    var nothingChosen: String { text("No Photo Selected", "Aucune photo sélectionnée") }
    var nothingChosenNote: String {
        text(
            "Select one or more photos to write their date, their place and their caption.",
            "Sélectionnez une ou plusieurs photos pour inscrire leur date, leur lieu et leur légende."
        )
    }
    func chosenCount(_ count: Int) -> String {
        text("\(number(count)) photos selected", "\(number(count)) photos sélectionnées")
    }
    func severalValues(_ count: Int, of all: Int) -> String {
        text("Several values (\(count) of \(all))", "Plusieurs valeurs (\(count) sur \(all))")
    }
    var rating: String { text("Rating", "Note") }
    var dismiss: String { text("Dismiss", "Ignorer") }
    var useDate: String { text("Use This Date", "Utiliser cette date") }
    var usePlace: String { text("Use This Place", "Utiliser ce lieu") }
    var dimensions: String { text("Dimensions", "Dimensions") }
    var device: String { text("Camera or Scanner", "Appareil ou numériseur") }
    var showEachCopy: String { text("Show Each Copy", "Afficher chaque copie") }
    var fileSize: String { text("Size", "Taille") }
    var fileDetails: String { text("Stars and File", "Étoiles et fichier") }

    // Date
    var date: String { text("Date", "Date") }
    var datePrompt: String { text("July 1978, circa 1965…", "juillet 1978, vers 1965…") }
    var dateExamples: String {
        text(
            "For example: September 12, 1978, July 1978, 1978 or circa 1965.",
            "Par exemple : 12 septembre 1978, juillet 1978, 1978 ou vers 1965."
        )
    }
    var dateUnknown: String {
        text(
            "Verso does not recognize this date. Try July 1978, or circa 1965.",
            "Verso ne reconnaît pas cette date. Essayez juillet 1978, ou vers 1965."
        )
    }
    var chooseDate: String { text("Choose in the Calendar", "Choisir dans le calendrier") }
    func precision(_ precision: TypedDate.Precision) -> String {
        switch precision {
        case .exact: text("Exact date", "Date exacte")
        case .monthYear: text("Month and year", "Mois et année")
        case .year: text("Year only", "Année seulement")
        case .circa: text("Approximate", "Approximative")
        }
    }
    var dateIsRight: String { text("The Date Is Right", "La date est bonne") }
    func problem(_ problem: DateProblem) -> String {
        let name = problem.person?.name ?? ""
        switch problem.kind {
        case .future: return text("This date is in the future.", "Cette date est dans le futur.")
        case .tooOld: return text("Photography did not exist yet.", "La photographie n’existait pas encore.")
        case .unreadable:
            return text("The date in this photo does not exist.", "La date inscrite dans cette photo n’existe pas.")
        case .beforeBirth:
            let year = problem.person?.birthYear.map(String.init) ?? ""
            return text(
                "The date is before the birth of \(name) (\(year)). Correct the date, or the year of birth:",
                "La date précède la naissance de \(name) (\(year)). Corrigez la date, ou l’année de naissance :"
            )
        case .afterDeath:
            let year = problem.person?.deathYear.map(String.init) ?? ""
            return text(
                "The date is after the death of \(name) (\(year)). Correct the date, or the year of death:",
                "La date suit le décès de \(name) (\(year)). Corrigez la date, ou l’année de décès :"
            )
        }
    }
    var unclearPrintedDate: String {
        text("This printed date can be read in two ways:", "Cette date imprimée se lit de deux façons :")
    }
    var printedDate: String { text("Date printed on the photo, to check:", "Date imprimée sur la photo, à vérifier :") }
    var suggestedDate: String { text("Suggested date:", "Date suggérée :") }
    var neighborSays: String { text("From the photo beside it:", "Selon la photo voisine :") }
    func quoted(_ text: String) -> String { self.text("“\(text)”", "« \(text) »") }
    func source(of date: PhotoSuggestions.Date) -> String {
        let evidence = quoted(date.evidence)
        let source = switch date.source {
        case .printed: text("printed: \(evidence)", "imprimée : \(evidence)")
        case .roll:
            text("same roll as \(evidence)", "même rouleau que \(evidence)")
        case .filename: text("from the name \(evidence)", "d’après le nom \(evidence)")
        case .folder: text("from the folder \(evidence)", "d’après le dossier \(evidence)")
        }
        return text("\(date.confidence)% sure, \(source)", "sûr à \(date.confidence) %, \(source)")
    }

    // Estimate
    var probably: String { text("Probably", "Probablement") }
    var notEnoughClues: String {
        text("Not enough clues yet to suggest a period.", "Pas encore assez d’indices pour proposer une époque.")
    }
    func onDay(_ day: String) -> String { text("on \(day)", "le \(day)") }
    func circa(_ year: Int) -> String { text("Circa \(year)", "Vers \(year)") }
    func years(_ first: Int, _ last: Int) -> String {
        first == last ? text("in \(first)", "en \(first)") : text("between \(first) and \(last)", "entre \(first) et \(last)")
    }
    private func datedPhotos(_ count: Int) -> String {
        count == 1 ? text("1 dated photo", "1 photo datée") : text("\(number(count)) dated photos", "\(number(count)) photos datées")
    }
    func clue(_ clue: DateEstimate.Clue) -> String {
        let names = clue.names.formatted(.list(type: .and).locale(locale))
        let (photos, when) = (datedPhotos(clue.photoCount), years(clue.firstYear, clue.lastYear))
        switch clue.kind {
        case .event: return text("Same event as \(photos), \(when)", "Même événement que \(photos), \(when)")
        case .scene: return text("Same scene as \(photos), \(when)", "Même scène que \(photos), \(when)")
        case .people where clue.names.count > 1:
            return text("\(names) together in \(photos), \(when)", "\(names) ensemble sur \(photos), \(when)")
        case .people: return text("\(names) in \(photos), \(when)", "\(names) sur \(photos), \(when)")
        case .face:
            return text(
                "The face of \(names) looks the most like \(photos), \(when)",
                "Le visage de \(names) ressemble le plus à \(photos), \(when)"
            )
        case .folder: return text("\(photos) in the same folder, \(when)", "\(photos) dans le même dossier, \(when)")
        case .place where clue.names.isEmpty:
            return text(
                "For your information: \(photos) within 200 m, mostly \(when)",
                "Pour information : \(photos) à moins de 200 m, surtout \(when)"
            )
        case .place:
            return text(
                "For your information: \(photos) of the same place (\(names)), mostly \(when)",
                "Pour information : \(photos) du même endroit (\(names)), surtout \(when)"
            )
        case .print:
            return text("Same shape and colors as \(photos), \(when)", "Même format et mêmes couleurs que \(photos), \(when)")
        case .birth: return text("Birth of \(names): \(clue.firstYear)", "Naissance de \(names) : \(clue.firstYear)")
        case .death: return text("Death of \(names): \(clue.firstYear)", "Décès de \(names) : \(clue.firstYear)")
        case .eventBirth:
            return text(
                "Birth of \(names), in another photo of the same event: \(clue.firstYear)",
                "Naissance de \(names), sur une autre photo du même événement : \(clue.firstYear)"
            )
        case .eventDeath:
            return text(
                "Death of \(names), in another photo of the same event: \(clue.firstYear)",
                "Décès de \(names), sur une autre photo du même événement : \(clue.firstYear)"
            )
        }
    }
    var pointsElsewhere: String { text("Points elsewhere:", "Indice contraire :") }
    func openProof(_ year: Int) -> String { text("Open the photo of \(year)", "Ouvrir la photo de \(year)") }
    var printed: String { text("printed", "imprimée") }
    func sign(_ sign: DateEstimate.Sign) -> String {
        switch sign {
        case .christmas:
            text(
                "A Christmas tree or decoration is visible: probably during the holidays",
                "Sapin ou décor de Noël visible : probablement pendant les Fêtes"
            )
        case .halloween:
            text(
                "A carved pumpkin is visible: probably around Halloween",
                "Citrouille sculptée visible : probablement autour de l’Halloween"
            )
        case .snow: text("Snow is visible (cold season)", "Neige visible (saison froide)")
        case .snowNovemberToApril:
            text("Snow is visible (cold season, November to April)", "Neige visible (saison froide, novembre à avril)")
        case .snowMayToOctober:
            text("Snow is visible (cold season, May to October)", "Neige visible (saison froide, mai à octobre)")
        }
    }

    // Births and deaths
    var lifeYears: String { text("Births and Deaths", "Naissances et décès") }
    var birth: String { text("Birth", "Naissance") }
    var death: String { text("Death", "Décès") }
    func writeYear(_ years: ClosedRange<Int>) -> String {
        text(
            "Write four digits, from \(years.lowerBound) to \(years.upperBound).",
            "Écrivez quatre chiffres, de \(years.lowerBound) à \(years.upperBound)."
        )
    }
    func birthYear(of name: String) -> String { text("Year of birth of \(name)", "Année de naissance de \(name)") }
    func deathYear(of name: String) -> String {
        text("Year of death of \(name), if it is known", "Année de décès de \(name), si elle est connue")
    }
    func fromContact(_ name: String) -> String {
        text("From the contact “\(name)”, to confirm", "Selon le contact « \(name) », à confirmer")
    }
    func yearFromContact(_ name: String) -> String {
        text("From the contact “\(name)”", "Selon le contact « \(name) »")
    }
    func confirmYear(_ year: Int) -> String { text("Confirm \(year)", "Confirmer \(year)") }

    // Place
    var place: String { text("Place", "Lieu") }
    var placePrompt: String { text("City, museum, address…", "Ville, musée, adresse…") }
    var removePlace: String { text("Remove This Place", "Retirer ce lieu") }
    var searchPlacesOnline: String { text("Search on the Map", "Rechercher sur la carte") }
    var searchPlacesOnlineNote: String {
        text("The text of this field is sent to OpenStreetMap.", "Le texte de ce champ est envoyé à OpenStreetMap.")
    }
    var searchingPlaces: String { text("Searching on the map…", "Recherche sur la carte…") }
    var placeNotFound: String {
        text(
            "The map does not know this place. You can keep what you typed.",
            "La carte ne connaît pas ce lieu. Vous pouvez garder ce que vous avez tapé."
        )
    }
    var placeSearchFailed: String {
        text("The search did not work. Check the connection.", "La recherche n’a pas fonctionné. Vérifiez la connexion.")
    }
    func source(of place: PlaceSuggestion) -> String {
        switch place.source {
        case .local: text("On this Mac", "Sur ce Mac")
        case .openstreetmap: "OpenStreetMap"
        case .photo: text("Another photo", "Autre photo")
        }
    }
    func eventPlace(_ event: EventPlace) -> String {
        if !event.place.isSure {
            return text("This event has several places. Choose the right one:", "Cet événement a plusieurs lieux. Choisissez le bon :")
        }
        return event.isConfirmed
            ? text("Place of this event:", "Lieu de cet événement :")
            : text("Place of photos that seem to be from the same event:", "Lieu de photos qui semblent du même événement :")
    }

    // People and story
    var people: String { text("People", "Personnes") }
    var peoplePrompt: String { text("Jeanne, Paul…", "Jeanne, Paul…") }
    var inContacts: String { text("In Contacts", "Dans Contacts") }
    func createContact(_ name: String) -> String {
        text("Create “\(name)” in Contacts…", "Créer « \(name) » dans Contacts…")
    }
    var story: String { text("Caption", "Légende") }
    var storyPrompt: String { text("What happened that day…", "Ce qui s’est passé ce jour-là…") }
    var textOnBack: String { text("Text read on the photo, to check:", "Texte lu sur la photo, à vérifier :") }
    var suggestedCaption: String { text("Suggested caption:", "Légende proposée :") }
    var useCaption: String { text("Use This Caption", "Utiliser cette légende") }
    var emptyFieldsNote: String {
        text("A field left as it is changes nothing in the photos.", "Un champ laissé tel quel ne change rien dans les photos.")
    }

    // Contact
    var newContact: String { text("New Contact", "Nouveau contact") }
    var newContactNote: String {
        text("This person is added to the Contacts app of this Mac.", "Cette personne est ajoutée à l’app Contacts de ce Mac.")
    }
    var firstName: String { text("First name", "Prénom") }
    var lastName: String { text("Last name", "Nom de famille") }
    var nickname: String { text("Nickname", "Surnom") }
    var email: String { text("Email", "Courriel") }
    var phone: String { text("Phone", "Téléphone") }
    var usePortrait: String { text("Use the face as the picture of the contact", "Utiliser le visage comme photo du contact") }
    var create: String { text("Create", "Créer") }
    func contactReady(_ name: String, isNew: Bool) -> String {
        isNew
            ? text("“\(name)” was added to Contacts.", "« \(name) » a été ajouté à Contacts.")
            : text("“\(name)” was already in Contacts.", "« \(name) » était déjà dans Contacts.")
    }

    // Picture
    func suggestedRotation(_ degrees: Int) -> String {
        text("This photo seems turned. Rotate it by \(degrees)°?", "Cette photo semble tournée. La pivoter de \(degrees)° ?")
    }
    var rotate: String { text("Rotate", "Pivoter") }
    var tagFaces: String { text("Name Faces…", "Nommer les visages…") }
    var changePerson: String { text("Wrong Person…", "Mauvaise personne…") }
    func isNot(_ name: String) -> String { text("This Is Not \(name)…", "Ce n’est pas \(name)…") }
    var changeNameEverywhere: String { text("Change the Name…", "Changer le nom…") }
    var birthAndContact: String { text("Birth and Contact…", "Naissance et contact…") }
    func inContacts(as contact: String) -> String { text("In Contacts: \(contact)", "Dans Contacts : \(contact)") }
    var chooseOtherContact: String { text("Choose Another Contact…", "Choisir un autre contact…") }
    var choosePhotosToCorrect: String {
        text("Only one photo is wrong? Choose it.", "Une seule est fausse ? Choisissez-la.")
    }
    func whoIsReally(_ count: Int) -> String {
        count == 1 ? text("Who is on this photo?", "Qui est sur cette photo ?") : text("Who is on these photos?", "Qui est sur ces photos ?")
    }
    func wrongPersonNote(_ name: String, _ count: Int) -> String {
        text(
            "The right name replaces “\(name)” \(inPhotos(count)). Without a name, “\(name)” is only removed.",
            "Le bon nom remplace « \(name) » \(inPhotos(count)). Sans nom, « \(name) » est seulement enlevé."
        )
    }
    var rightNamePrompt: String { text("The right name", "Le bon nom") }
    var changeName: String { text("Change", "Changer") }
    var removeName: String { text("Remove the Name", "Enlever le nom") }
    func changedNameNotice(_ old: String, _ new: String, _ count: Int) -> String {
        new.isEmpty
            ? text("“\(old)” removed \(inPhotos(count)).", "« \(old) » enlevé \(inPhotos(count)).")
            : text("“\(old)” is now “\(new)” \(inPhotos(count)).", "« \(old) » est maintenant « \(new) » \(inPhotos(count)).")
    }
    var addName: String { text("Name", "Nommer") }
    func tagFaces(_ count: Int) -> String {
        count == 0 ? tagFaces : text("Name Faces (\(count))…", "Nommer les visages (\(count))…")
    }
    var restoreColors: String { text("Restore Colors…", "Restaurer les couleurs…") }
    var splitScan: String { text("Split the Scanned Image", "Découper l’image numérisée") }

    // Voice
    var tellStory: String { text("Tell the Story", "Raconter la photo") }
    var stopListening: String { text("Stop", "Arrêter") }
    var preparingMicrophone: String { text("Preparing the microphone…", "Préparation du micro…") }
    var speakNaturally: String {
        text(
            "Speak naturally, for example: “July 1978 in Montreal with Jeanne and Paul”. Nothing leaves this Mac.",
            "Parlez naturellement, par exemple : « Juillet 1978 à Montréal avec Jeanne et Paul ». Rien ne quitte ce Mac."
        )
    }
    var voiceWillStay: String { text("Your voice will stay beside the photo.", "Votre voix sera gardée à côté de la photo.") }
    var voiceWillReplace: String {
        text(
            "Your voice will stay beside the photo, and the older one will go to the Trash.",
            "Votre voix sera gardée à côté de la photo, et l’ancienne ira à la corbeille."
        )
    }
    var playVoice: String { text("Listen to the Voice", "Écouter la voix") }
    var pauseVoice: String { text("Pause the Voice", "Mettre la voix en pause") }
    var voicePosition: String { text("Position in the recording", "Position dans l’enregistrement") }
    var removeVoice: String { text("Move the Voice to the Trash", "Mettre la voix à la corbeille") }
    var voiceNotPlayable: String { text("This recording cannot be played.", "Cet enregistrement ne peut pas être lu.") }
    var voiceKept: String { text("Voice kept beside the photo.", "Voix gardée à côté de la photo.") }
    var voiceKeptWithStory: String {
        text(
            "Voice kept beside the photo. Its words are in the caption.",
            "Voix gardée à côté de la photo. Ses mots sont dans la légende."
        )
    }
    var storyReady: String {
        text("Your words are in the caption.", "Vos mots sont dans la légende.")
    }
    var storyCompletedCaption: String {
        text(
            "This photo already had a caption. Your words were added to it.",
            "Cette photo avait déjà une légende. Vos mots ont été ajoutés à la suite."
        )
    }
    var useStoryOnly: String { text("Only My Words", "Seulement mes mots") }
    var keepCaptionFromBefore: String { text("Keep the Old One", "Garder l’ancienne") }
    var storySaysDate: String { text("The photo has another date. You said:", "La photo a une autre date. Vous avez dit :") }
    var replaceDate: String { text("Replace the Date", "Remplacer la date") }
    var storySaysPlace: String { text("The photo has another place. You said:", "La photo a un autre lieu. Vous avez dit :") }
    var replacePlace: String { text("Replace the Place", "Remplacer le lieu") }
    var voiceRemoved: String {
        text("Voice moved to the Trash. The photo did not change.", "Voix mise à la corbeille. La photo n’a pas changé.")
    }

    // Saving
    func waitingText(_ count: Int) -> String {
        text("Unsaved text for \(number(count)) photos.", "Texte en attente pour \(number(count)) photos.")
    }
    var chooseThem: String { text("Select Them", "Les sélectionner") }
    var useLastSaved: String { text("Use Last Date and Place", "Reprendre date et lieu") }
    var discard: String { text("Discard", "Abandonner") }
    /// Says what the button writes, and in how many photos.
    func save(_ fields: DraftFields, in count: Int) -> String {
        let photos = number(count)
        return switch (fields.date != nil, fields.place != nil, fields.people != nil, fields.caption != nil) {
        case (true, false, false, false): text("Date \(photos) Photos", "Dater \(photos) photos")
        case (false, true, false, false): text("Place \(photos) Photos", "Situer \(photos) photos")
        case (false, false, true, false): text("Name People in \(photos) Photos", "Nommer dans \(photos) photos")
        case (false, false, false, true): text("Caption \(photos) Photos", "Légender \(photos) photos")
        default: text("Save in \(photos) Photos", "Enregistrer dans \(photos) photos")
        }
    }

    // Results
    private func inPhotos(_ count: Int) -> String {
        count == 1 ? text("in 1 photo", "dans 1 photo") : text("in \(number(count)) photos", "dans \(number(count)) photos")
    }
    func savedNotice(_ count: Int) -> String { text("Saved \(inPhotos(count)).", "Enregistré \(inPhotos(count)).") }
    func namedNotice(_ name: String, _ count: Int) -> String {
        text("\(name) is now named \(inPhotos(count)).", "\(name) : nom inscrit \(inPhotos(count)).")
    }
    func ratedNotice(_ stars: Int) -> String {
        switch stars {
        case 0: text("Stars removed.", "Étoiles retirées.")
        case 1: text("1 star saved in the photo.", "1 étoile enregistrée dans la photo.")
        default: text("\(stars) stars saved in the photo.", "\(stars) étoiles enregistrées dans la photo.")
        }
    }
    func favoriteNotice(_ isFavorite: Bool, _ count: Int) -> String {
        switch (isFavorite, count) {
        case (true, 1): text("The photo is a favorite.", "La photo est dans les favoris.")
        case (true, _): text("\(count) photos are favorites.", "\(count) photos sont dans les favoris.")
        case (false, 1): text("The photo is no longer a favorite.", "La photo n’est plus dans les favoris.")
        case (false, _): text("\(count) photos are no longer favorites.", "\(count) photos ne sont plus dans les favoris.")
        }
    }
    func rotatedNotice(_ count: Int) -> String {
        count == 1
            ? text("1 photo rotated, without losing quality.", "1 photo pivotée, sans perte de qualité.")
            : text("\(number(count)) photos rotated, without losing quality.", "\(number(count)) photos pivotées, sans perte de qualité.")
    }
    func splitNotice(_ count: Int) -> String {
        count == 1
            ? text("1 photo cut out of the image. The original did not change.", "1 photo découpée de l’image. L’original n’a pas changé.")
            : text("\(count) photos cut out of the image. The original did not change.", "\(count) photos découpées de l’image. L’original n’a pas changé.")
    }
    var nothingToSplit: String {
        text("Verso does not see separate photos in this image.", "Verso ne voit pas de photos séparées dans cette image.")
    }

    /// Why photos were not changed, or `nil` when they all were.
    func failure(of result: ApplyMetadataBatchResultDTO) -> String? {
        guard result.failedCount > 0 || result.firstError != nil else { return nil }
        let reason = result.firstErrorCode.flatMap(reason) ?? result.firstError ?? ""
        return switch result.failedCount {
        case 0: reason
        case 1: text("1 photo did not change. \(reason)", "1 photo n’a pas changé. \(reason)")
        default:
            text(
                "\(number(result.failedCount)) photos did not change. \(reason)",
                "\(number(result.failedCount)) photos n’ont pas changé. \(reason)"
            )
        }
    }

    private func reason(_ code: String) -> String? {
        switch code {
        case "toolMissing":
            text("The component that edits photos is missing. Reinstall Verso.", "Le composant qui modifie les photos est absent. Réinstallez Verso.")
        case "toolFailed":
            text("The component that edits photos stopped. Try again.", "Le composant qui modifie les photos s’est arrêté. Réessayez.")
        case "fileMissing": text("The file is no longer in this folder.", "Le fichier n’est plus dans ce dossier.")
        case "fileLocked": text("The file is locked or read-only.", "Le fichier est verrouillé ou en lecture seule.")
        case "fileUnreadable":
            text("The file cannot be read. It may be damaged.", "Le fichier est illisible. Il est peut-être endommagé.")
        case "changedElsewhere":
            text("Another app changed the file, so Verso left it as is.", "Une autre app a modifié le fichier. Verso n’y a pas touché.")
        case "writeFailed":
            text(
                "The disk refused the change. Check the free space and the permissions of the folder.",
                "Le disque a refusé la modification. Vérifiez l’espace libre et les autorisations du dossier."
            )
        case "verificationFailed":
            text(
                "The saved values did not match, so the original was kept.",
                "Les valeurs enregistrées ne correspondaient pas. L’original est resté intact."
            )
        case "rotationUnsupported":
            text("This format cannot be rotated without losing quality.", "Ce format ne peut pas être pivoté sans perte de qualité.")
        case "invalidValue": text("One of the values is not valid.", "Une des valeurs n’est pas valide.")
        case "historyUnavailable":
            text(
                "The undo history could not be saved, so nothing was changed.",
                "L’historique d’annulation n’a pas pu être enregistré. Rien n’a été modifié."
            )
        default: nil
        }
    }

    // Similar photos
    func similarPhotos(_ count: Int) -> String {
        count == 1
            ? text("1 other photo seems to show the same scene, without a date or a place.", "1 autre photo semble montrer la même scène, sans date ou sans lieu.")
            : text(
                "\(number(count)) other photos seem to show the same scene, without a date or a place.",
                "\(number(count)) autres photos semblent montrer la même scène, sans date ou sans lieu."
            )
    }
    func applyToSimilar(_ count: Int) -> String {
        count == 1 ? text("Write in This Photo", "Inscrire dans cette photo") : text("Write in \(number(count)) Photos", "Inscrire dans \(number(count)) photos")
    }

    // Description
    var describePhoto: String { text("Describe the Photo", "Décrire la photo") }
    var describing: String { text("Looking at the photo…", "Verso regarde la photo…") }
    var proposedDescription: String { text("Suggested caption", "Légende proposée") }
    var addAfterCaption: String { text("Add After", "Ajouter à la suite") }
    var replaceCaption: String { text("Replace", "Remplacer") }
    var nothingToDescribe: String {
        text("Verso has nothing sure enough to propose.", "Verso n’a rien d’assez sûr à proposer.")
    }
    var photoDescriptions: String { text("Captions Written by AI", "Légendes écrites par l’IA") }
    func photoDescriptionsNote(_ size: Int64) -> String {
        text(
            "An AI writes a caption for a photo, and you decide. It takes \(bytes(size)) and runs on this Mac: no photo is sent.",
            "Une IA écrit une légende pour une photo, et vous décidez. Elle prend \(bytes(size)) et travaille sur ce Mac : aucune photo n’est envoyée."
        )
    }
    var downloadModelQuestion: String {
        text("Download the model that describes photos?", "Télécharger le modèle qui décrit les photos ?")
    }
    func downloadModelNote(_ size: Int64) -> String {
        text(
            "An AI writes the text, and it can be wrong. Its model, Qwen3.5, comes from the site Hugging Face and takes \(bytes(size)) on this Mac. Your photos never leave it. You can remove the model in Settings.",
            "Une IA écrit le texte, et elle peut se tromper. Son modèle, Qwen3.5, vient du site Hugging Face et prend \(bytes(size)) sur ce Mac. Vos photos n’en sortent jamais. Vous pourrez retirer le modèle dans les réglages."
        )
    }
    var continueDownload: String { text("Continue", "Continuer") }
    var removeModel: String { text("Remove", "Retirer") }
    func downloadProgress(_ done: Int64, of total: Int64) -> String {
        text("\(bytes(done)) of \(bytes(total))", "\(bytes(done)) sur \(bytes(total))")
    }
    private func bytes(_ count: Int64) -> String {
        count.formatted(.byteCount(style: .file).locale(Locale(identifier: languageCode)))
    }

    // Faces
    var facesToName: String { text("Faces to Identify", "Visages à identifier") }
    var facesStayHere: String { text("The analysis stays on this Mac.", "L’analyse reste sur ce Mac.") }
    var lookingForFaces: String { text("Looking for faces…", "Recherche des visages…") }
    var lookAgain: String { text("Look Again", "Actualiser") }
    var whoIsIt: String { text("Who is this?", "Qui est-ce ?") }
    func isIt(_ name: String) -> String { text("Is this \(name)?", "Est-ce \(name) ?") }
    var personName: String { text("Name", "Nom") }
    var notThisPerson: String { text("Not This Person", "Pas cette personne") }
    var ignoreFaces: String { text("Ignore", "Ignorer") }
    func confirm(_ count: Int) -> String { text("Confirm (\(count))", "Confirmer (\(count))") }
    func copies(_ count: Int) -> String {
        text("\(count) copies of the same picture", "\(count) copies de la même image")
    }
    var openInQuickLook: String { text("Open in Quick Look", "Ouvrir dans Coup d’œil") }
}
