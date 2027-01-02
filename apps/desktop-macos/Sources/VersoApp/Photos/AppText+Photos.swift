import Foundation

/// The texts of the Photos screen.
extension AppText {
    var locale: Locale { Locale(identifier: isEnglish ? "en_CA" : "fr_CA") }

    // Photos
    func photoCount(_ count: Int) -> String {
        let number = count.formatted(.number.locale(locale))
        return count == 1 ? text("1 photo", "1 photo") : text("\(number) photos", "\(number) photos")
    }
    func photoCount(_ count: Int, of all: Int) -> String {
        let number = count.formatted(.number.locale(locale))
        return text("\(number) of \(photoCount(all))", "\(number) sur \(photoCount(all))")
    }
    func selectedCount(_ count: Int, of all: Int) -> String {
        let number = count.formatted(.number.locale(locale))
        let total = all.formatted(.number.locale(locale))
        return text(
            "\(number) of \(total) selected",
            count == 1 ? "\(number) sur \(total) sélectionnée" : "\(number) sur \(total) sélectionnées"
        )
    }
    var noDate: String { text("No date", "Sans date") }
    var video: String { text("Video", "Vidéo") }
    var notSaved: String { text("Text not saved yet", "Texte pas encore enregistré") }
    func starCount(_ count: Int) -> String {
        count == 1 ? text("1 star", "1 étoile") : text("\(count) stars", "\(count) étoiles")
    }
    var topOfFolder: String { text("Top of the Folder", "Racine du dossier") }
    var selectSection: String { text("Select", "Sélectionner") }
    var deselect: String { text("Deselect", "Désélectionner") }

    // Actions
    var removeFavorite: String { text("Remove from Favorites", "Retirer des favoris") }
    var revealInFinder: String { text("Show in Finder", "Afficher dans le Finder") }
    var removeFromAlbum: String { text("Remove from Album", "Retirer de l’album") }
    var sendToApplePhotos: String { text("Send to Apple Photos…", "Envoyer vers Apple Photos…") }
    var exportPhotos: String { text("Export Copies…", "Exporter des copies…") }
    var share: String { text("Share…", "Partager…") }

    // One photo in large
    var closePhoto: String { text("Back to Photos", "Revenir aux photos") }
    var previousPhoto: String { text("Previous Photo", "Photo précédente") }
    var nextPhoto: String { text("Next Photo", "Photo suivante") }
    func position(_ position: Int, of count: Int) -> String {
        let (number, all) = (position.formatted(.number.locale(locale)), count.formatted(.number.locale(locale)))
        return text("\(number) of \(all)", "\(number) sur \(all)")
    }
    var photoZoom: String { text("Zoom of the photo", "Zoom de la photo") }
    var playSlideshow: String { text("Play Slideshow", "Lancer le diaporama") }
    var stopSlideshow: String { text("Stop Slideshow", "Arrêter le diaporama") }
    var showFaceNames: String { text("Show Face Names", "Afficher les noms des visages") }
    var photoInCloud: String {
        text("This photo is in iCloud. This is a small version.", "Cette photo est dans iCloud. En voici une petite version.")
    }
    var cannotPlayVideo: String {
        text(
            "macOS cannot play this video. Open it with another app from the Photo menu.",
            "macOS ne peut pas lire cette vidéo. Ouvrez-la avec une autre app depuis le menu Photo."
        )
    }

    // Layout and order
    var layout: String { text("Layout", "Disposition") }
    var asGrid: String { text("as Grid", "Par grille") }
    var asList: String { text("as List", "Par liste") }
    var largerPictures: String { text("Larger Pictures", "Agrandir les images") }
    var smallerPictures: String { text("Smaller Pictures", "Réduire les images") }
    var pictureSize: String { text("Size of the pictures", "Taille des images") }
    var filterAndSort: String { text("Filter and Sort", "Filtrer et trier") }
    var filterPhotos: String { text("Filter", "Filtrer") }
    var filterAll: String { text("All Photos", "Toutes les photos") }
    var filterMissingDate: String { text("Without a Date", "Sans date") }
    var filterMissingPlace: String { text("Without a Place", "Sans lieu") }
    var filterIncomplete: String { text("Incomplete", "Incomplètes") }
    var filterFavorites: String { text("Favorites", "Favoris") }
    var sortBy: String { text("Sort By", "Trier par") }
    var sortName: String { text("Name", "Nom") }
    var sortDate: String { text("Date", "Date") }
    var sortPlace: String { text("Place", "Lieu") }
    var sortPeople: String { text("People", "Personnes") }
    var sortRating: String { text("Rating", "Note") }
    var sortSize: String { text("Size", "Taille") }
    var sortModified: String { text("Date Modified", "Date de modification") }
    var ascending: String { text("Ascending", "Croissant") }
    var descending: String { text("Descending", "Décroissant") }

    // Search
    var search: String { text("Search", "Rechercher") }
    var moreActions: String { text("More actions", "Plus d’actions") }
    var searchIn: String { text("Search:", "Rechercher :") }
    func removeFromSearch(_ name: String) -> String {
        text("Remove “\(name)” from the search", "Retirer « \(name) » de la recherche")
    }
    var saveSearch: String { text("Create a Smart Album…", "Créer un album intelligent…") }
    var restoreSearch: String { text("Show the Album Again", "Revenir à l’album") }
    var updateAlbum: String { text("Update Album", "Mettre à jour l’album") }
    var saveSearchTitle: String { text("New Smart Album", "Nouvel album intelligent") }
    var saveSearchNote: String {
        text(
            "It shows the photos of all your folders that match this search, even the ones you add later.",
            "Il montre les photos de tous vos dossiers qui correspondent à cette recherche, même celles que vous ajouterez plus tard."
        )
    }
    var albumName: String { text("Album name", "Nom de l’album") }
    var createAlbum: String { text("Create Album", "Créer l’album") }

    var actionFailed: String { text("Verso could not finish this action.", "Verso n’a pas pu terminer cette action.") }

    // Without photos
    var noPhoto: String { text("No Photos", "Aucune photo") }
    var emptyFolderNote: String {
        text("Photos that you add to this folder appear here.", "Les photos ajoutées à ce dossier s’affichent ici.")
    }
    var emptyAlbumNote: String {
        text(
            "Drag photos from a folder onto this album in the sidebar.",
            "Glissez des photos d’un dossier sur cet album, dans la barre latérale."
        )
    }
    var noResult: String { text("No Results", "Aucun résultat") }
    var noResultNote: String {
        text("No photo matches this search.", "Aucune photo ne correspond à cette recherche.")
    }
    func searchInFolder(_ name: String) -> String {
        text("Search in “\(name)”", "Rechercher dans « \(name) »")
    }
    var showEverything: String { text("Show All Photos", "Afficher toutes les photos") }
    var noAccess: String { text("No Access to This Folder", "Aucun accès à ce dossier") }
    var noAccessNote: String {
        text(
            "macOS does not let Verso read it. Choose the folder again to allow it.",
            "macOS ne laisse pas Verso le lire. Choisissez de nouveau le dossier pour l’autoriser."
        )
    }
    var grantAccessAgain: String { text("Choose Folder…", "Choisir le dossier…") }
}
