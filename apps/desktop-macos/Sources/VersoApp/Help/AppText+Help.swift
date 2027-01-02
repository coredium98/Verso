/// The pages of the help, short enough to be read while doing what they say.
extension AppText {
    var searchHelp: String { text("Search Help", "Rechercher dans l’aide") }
    var noHelpFound: String { text("No Help Page Found", "Aucune page d’aide trouvée") }

    private func menuPath(_ menu: String, _ item: String) -> String { "\(menu) > \(item)" }

    func helpTopic(_ id: HelpTopic.ID) -> HelpTopic {
        switch id {
        case .start:
            HelpTopic(
                id: id, symbol: .folder,
                title: text("Add Your Photos", "Ajouter vos photos"),
                intro: text(
                    "Verso works with the folders that you already have. Your photos stay where they are.",
                    "Verso travaille avec les dossiers que vous avez déjà. Vos photos restent où elles sont."
                ),
                steps: [
                    text(
                        "Choose \(menuPath(file, addFolder)), or drag a folder from the Finder to the sidebar.",
                        "Choisissez \(menuPath(file, addFolder)), ou glissez un dossier du Finder vers la barre latérale."
                    ),
                    text(
                        "Click a folder in the sidebar to see its overview, its photos and its organization.",
                        "Cliquez sur un dossier de la barre latérale pour voir son aperçu, ses photos et son organisation."
                    ),
                    text(
                        "New photos appear by themselves when they arrive in the folder.",
                        "Les nouvelles photos apparaissent toutes seules quand elles arrivent dans le dossier."
                    ),
                ]
            )
        case .details:
            HelpTopic(
                id: id, symbol: .calendar,
                title: text("Say When, Where and Who", "Dire quand, où et qui"),
                intro: text(
                    "The date, the place, the people and the caption are saved in the photo itself. Other apps can read them.",
                    "La date, le lieu, les personnes et la légende sont enregistrées dans la photo. Les autres apps peuvent les lire."
                ),
                steps: [
                    text(
                        "Open the \(photos) tab and choose one or more photos.",
                        "Ouvrez l’onglet \(photos) et choisissez une ou plusieurs photos."
                    ),
                    text(
                        "In the inspector, write the date as you would say it: July 1978, or circa 1965.",
                        "Dans l’inspecteur, écrivez la date comme vous la diriez : juillet 1978, ou vers 1965."
                    ),
                    text(
                        "Click \(describePhoto) to get a caption. Read it before you use it: Verso can be wrong.",
                        "Cliquez sur \(describePhoto) pour obtenir une légende. Lisez-la avant de l’utiliser : Verso peut se tromper."
                    ),
                    text(
                        "What Verso suggests is never saved before you accept it.",
                        "Ce que Verso suggère n’est jamais enregistré avant que vous l’acceptiez."
                    ),
                    text(
                        "For one photo, what you write is saved by itself. Press Command-Return to go to the next one.",
                        "Pour une photo, ce que vous écrivez s’enregistre tout seul. Appuyez sur Commande-Retour pour passer à la suivante."
                    ),
                    text(
                        "For several photos, a button says how many of them receive what you wrote.",
                        "Pour plusieurs photos, un bouton dit combien d’entre elles reçoivent ce que vous avez écrit."
                    ),
                ]
            )
        case .browse:
            HelpTopic(
                id: id, symbol: .photoOnRectangle,
                title: text("Look at Your Photos", "Regarder vos photos"),
                intro: text(
                    "See the photos in a grid or in a list, or one at a time in large.",
                    "Voyez les photos en grille ou en liste, ou une à la fois en grand."
                ),
                steps: [
                    text(
                        "Press the Space bar to open a photo in large, and again to close it.",
                        "Appuyez sur la barre d’espace pour ouvrir une photo en grand, et encore pour la fermer."
                    ),
                    text(
                        "Use the arrow keys to go from one photo to the next.",
                        "Utilisez les flèches pour passer d’une photo à l’autre."
                    ),
                    text(
                        "Type 1 to 5 to give stars, 0 to remove them.",
                        "Tapez 1 à 5 pour donner des étoiles, 0 pour les retirer."
                    ),
                    text(
                        "Type a period to make a favorite. When it is no longer one, the photo has its earlier stars again.",
                        "Tapez un point pour en faire une favorite. Quand elle ne l’est plus, la photo retrouve ses étoiles d’avant."
                    ),
                    text(
                        "Choose \(menuPath(view, filterAndSort)) to see only some photos.",
                        "Choisissez \(menuPath(view, filterAndSort)) pour ne voir que certaines photos."
                    ),
                ]
            )
        case .faces:
            HelpTopic(
                id: id, symbol: .personCropCircle,
                title: text("Name the Faces", "Nommer les visages"),
                intro: text(
                    "Verso finds the faces and groups those that look alike. You say who they are.",
                    "Verso trouve les visages et regroupe ceux qui se ressemblent. C’est vous qui dites qui c’est."
                ),
                steps: [
                    text(
                        "In the overview of a folder, look for the faces to name under what is left to do.",
                        "Dans l’aperçu d’un dossier, cherchez les visages à nommer dans ce qu’il reste à faire."
                    ),
                    text(
                        "For one photo, click a face under “\(people)”, beside it.",
                        "Pour une seule photo, cliquez sur un visage sous « \(people) », à côté d’elle."
                    ),
                    text(
                        "Someone has the wrong name? Open them in the overview, then click “\(changeNameEverywhere)”.",
                        "Quelqu’un a le mauvais nom ? Ouvrez-le dans l’aperçu, puis cliquez sur « \(changeNameEverywhere) »."
                    ),
                    text("The analysis stays on this Mac.", "L’analyse reste sur ce Mac."),
                ]
            )
        case .undo:
            HelpTopic(
                id: id, symbol: .arrowUturnBackward,
                title: text("Undo and Redo", "Annuler et rétablir"),
                intro: text(
                    "Names, moves, the Trash, the details of the photos, the albums and the folders can all be undone.",
                    "Les noms, les déplacements, la corbeille, les détails des photos, les albums et les dossiers peuvent tous être annulés."
                ),
                steps: [
                    text(
                        "Choose \(menuPath(edit, undo)), or press Command-Z. The menu says what it takes back.",
                        "Choisissez \(menuPath(edit, undo)), ou appuyez sur Commande-Z. Le menu dit ce qu’il annule."
                    ),
                    text(
                        "To do it again, choose \(menuPath(edit, redo)), or press Shift-Command-Z.",
                        "Pour la refaire, choisissez \(menuPath(edit, redo)), ou appuyez sur Majuscule-Commande-Z."
                    ),
                    text(
                        "A new action replaces those that you undid.",
                        "Une nouvelle action remplace celles que vous avez annulées."
                    ),
                ]
            )
        case .names:
            HelpTopic(
                id: id, symbol: .listBullet,
                title: text("Put the Names in Order", "Mettre les noms en ordre"),
                intro: text(
                    "Verso can give each photo the name of its folder and a number, such as Chalet-1.",
                    "Verso peut donner à chaque photo le nom de son dossier et un numéro, comme Chalet-1."
                ),
                steps: [
                    text(
                        "Verso does not change any name until you ask for it.",
                        "Verso ne change aucun nom tant que vous ne le demandez pas."
                    ),
                    text(
                        "Open the \(organization) tab, then turn on the numbers for the new photos.",
                        "Ouvrez l’onglet \(organization), puis activez les numéros pour les nouvelles photos."
                    ),
                    text(
                        "To name one photo, click its name in the inspector.",
                        "Pour nommer une seule photo, cliquez sur son nom dans l’inspecteur."
                    ),
                    text(
                        "To change the names that are already there, use the \(folder) menu. You see the names before and after.",
                        "Pour changer les noms déjà là, utilisez le menu \(folder). Vous voyez les noms avant et après."
                    ),
                ]
            )
        case .overview:
            HelpTopic(
                id: id, symbol: .sparkles,
                title: text("See What Is Left to Do", "Voir ce qu’il reste à faire"),
                intro: text(
                    "The \(overview) tab counts what is missing in a folder and offers the most useful tasks first.",
                    "L’onglet \(overview) compte ce qui manque dans un dossier et propose d’abord les tâches les plus utiles."
                ),
                steps: [
                    text(
                        "Click a figure to see the photos without a date, a place, people or a caption.",
                        "Cliquez sur un chiffre pour voir les photos sans date, sans lieu, sans personnes ou sans légende."
                    ),
                    text(
                        "Each task opens its own tool. Nothing is saved before you check it.",
                        "Chaque tâche ouvre son outil. Rien n’est enregistré avant que vous l’ayez vérifié."
                    ),
                ]
            )
        case .duplicates:
            HelpTopic(
                id: id, symbol: .squareGrid,
                title: text("Merge the Photos That Look the Same", "Fusionner les photos qui se ressemblent"),
                intro: text(
                    "Verso finds the copies and the pictures that are almost the same. It never merges them by itself.",
                    "Verso trouve les copies et les images presque pareilles. Il ne les fusionne jamais tout seul."
                ),
                steps: [
                    text(
                        "At the bottom of the \(overview) tab, click \(mergeCopies), or the button that merges all the groups.",
                        "Au bas de l’onglet \(overview), cliquez sur \(mergeCopies), ou sur le bouton qui fusionne tous les groupes."
                    ),
                    text(
                        "Check what stays. The best photo receives the names, the date, the place and the caption of the others.",
                        "Vérifiez ce qui reste. La meilleure photo reçoit les noms, la date, le lieu et la légende des autres."
                    ),
                    text(
                        "When two copies do not say the same thing, choose what is right. Verso does not guess.",
                        "Quand deux copies ne disent pas la même chose, choisissez ce qui est juste. Verso ne devine pas."
                    ),
                    text(
                        "The others go to the Trash, and you can undo it.",
                        "Les autres vont à la corbeille, et vous pouvez l’annuler."
                    )
                ]
            )
        case .family:
            HelpTopic(
                id: id, symbol: .person,
                title: text("Ask the Family", "Demander à la famille"),
                intro: text(
                    "Send a few photos to someone who may know who is in them.",
                    "Envoyez quelques photos à quelqu’un qui sait peut-être qui s’y trouve."
                ),
                steps: [
                    text(
                        "Choose the photos, then \(menuPath(photo, askFamily))",
                        "Choisissez les photos, puis \(menuPath(photo, askFamily))"
                    ),
                    text(
                        "Send the file that Verso makes, or print it.",
                        "Envoyez le fichier que Verso crée, ou imprimez-le."
                    ),
                    text(
                        "When the answers come, choose \(menuPath(photo, readAnswers)) You check them before they are saved.",
                        "Quand les réponses arrivent, choisissez \(menuPath(photo, readAnswers)) Vous les vérifiez avant qu’elles soient enregistrées."
                    ),
                ]
            )
        case .share:
            HelpTopic(
                id: id, symbol: .rectangleStack,
                title: text("Share Your Photos", "Partager vos photos"),
                intro: text(
                    "The originals never change when you share a photo.",
                    "Les originaux ne changent jamais quand vous partagez une photo."
                ),
                steps: [
                    text(
                        "Choose the photos, then \(menuPath(file, share)) You can also drag them to another app.",
                        "Choisissez les photos, puis \(menuPath(file, share)) Vous pouvez aussi les glisser vers une autre app."
                    ),
                    text(
                        "For lighter copies, choose \(menuPath(photo, exportPhotos))",
                        "Pour des copies plus légères, choisissez \(menuPath(photo, exportPhotos))"
                    ),
                    text(
                        "For a book to print or to send, click \(makeBook) in the \(overview) tab.",
                        "Pour un livre à imprimer ou à envoyer, cliquez sur \(makeBook) dans l’onglet \(overview)."
                    ),
                    text(
                        "To see them on your iPhone, choose \(menuPath(photo, sendToApplePhotos))",
                        "Pour les voir sur votre iPhone, choisissez \(menuPath(photo, sendToApplePhotos))"
                    ),
                ]
            )
        case .print:
            HelpTopic(
                id: id, symbol: .photo,
                title: text("Print Photos", "Imprimer des photos"),
                intro: text(
                    "Print one photo as large as the paper, or several on each page.",
                    "Imprimez une photo aussi grande que le papier, ou plusieurs par page."
                ),
                steps: [
                    text(
                        "Choose the photos, then \(menuPath(file, printPhotos))",
                        "Choisissez les photos, puis \(menuPath(file, printPhotos))"
                    ),
                    text(
                        "Choose the paper, and 1, 2 or 4 photos per page.",
                        "Choisissez le papier, et 1, 2 ou 4 photos par page."
                    ),
                    text(
                        "A photo turns on the page when it is then larger.",
                        "Une photo tourne sur la page quand elle est alors plus grande."
                    ),
                ]
            )
        case .backup:
            HelpTopic(
                id: id, symbol: .externaldrive,
                title: text("Back Up Your Photos", "Sauvegarder vos photos"),
                intro: text(
                    "Keep a second copy of your folders on another disk. Verso reads each copy again to check it.",
                    "Gardez une deuxième copie de vos dossiers sur un autre disque. Verso relit chaque copie pour la vérifier."
                ),
                steps: [
                    text(
                        "Connect a disk, then choose \(menuPath(file, backUp))",
                        "Branchez un disque, puis choisissez \(menuPath(file, backUp))"
                    ),
                    text(
                        "The first time, choose where the backup goes. It starts right away.",
                        "La première fois, choisissez où va la sauvegarde. Elle commence tout de suite."
                    ),
                    text(
                        "To get photos back, click \(restore) in the \(protection) settings.",
                        "Pour retrouver des photos, cliquez sur \(restore) dans les réglages \(protection)."
                    ),
                ]
            )
        case .privacy:
            HelpTopic(
                id: id, symbol: .lockShield,
                title: text("What Stays on Your Mac", "Ce qui reste sur votre Mac"),
                intro: text(
                    "Your photos and the faces never leave this Mac, unless you share them.",
                    "Vos photos et les visages ne quittent jamais ce Mac, sauf si vous les partagez."
                ),
                steps: [
                    text(
                        "The towns are on your Mac. When you click Search on the Map, the text of the field is sent to OpenStreetMap.",
                        "Les villes sont sur votre Mac. Quand vous cliquez sur Rechercher sur la carte, le texte du champ est envoyé à OpenStreetMap."
                    ),
                    text(
                        "The map of the overview comes from Apple, which receives the region that it shows.",
                        "La carte de l’aperçu vient d’Apple, qui reçoit la région affichée."
                    ),
                    text(
                        "Verso asks GitHub for its latest version. You can turn it off in the settings.",
                        "Verso demande sa dernière version à GitHub. Vous pouvez le désactiver dans les réglages."
                    ),
                ]
            )
        case .shortcuts:
            HelpTopic(
                id: id, symbol: .sliderHorizontal,
                title: text("Keyboard Shortcuts", "Raccourcis clavier"),
                intro: text("The other shortcuts are beside the items of the menus.", "Les autres raccourcis sont à côté des éléments des menus."),
                steps: [
                    text("Space: open or close a photo", "Espace : ouvrir ou fermer une photo"),
                    text("Arrow keys: next or previous photo", "Flèches : photo suivante ou précédente"),
                    text("0 to 5: stars", "0 à 5 : étoiles"),
                    text("Period: favorite", "Point : favori"),
                    text("Command-F: search", "Commande-F : rechercher"),
                    text("Command-Return: next photo", "Commande-Retour : photo suivante"),
                    text("Command-R: \(rotateLeft). With Option: \(rotateRight)", "Commande-R : \(rotateLeft). Avec Option : \(rotateRight)"),
                    text("Control-Command-R: \(renamePhoto)", "Contrôle-Commande-R : \(renamePhoto)"),
                    text("Command-N: \(newAlbum)", "Commande-N : \(newAlbum)"),
                    text("Control-Command-N: \(newAlbumWithSelection)", "Contrôle-Commande-N : \(newAlbumWithSelection)"),
                    text("Shift-Command-E: \(exportPhotos)", "Majuscule-Commande-E : \(exportPhotos)"),
                    text("Command-Y: \(quickLook)", "Commande-Y : \(quickLook)"),
                    text(
                        "Delete: takes the photos out of the open album. They stay in their folder",
                        "Supprimer : retire les photos de l’album ouvert. Elles restent dans leur dossier"
                    ),
                    text("Command-Delete: \(trashPhotos)", "Commande-Supprimer : \(trashPhotos)"),
                    text(
                        "Command-1, 2 and 3: \(overview), \(photos) and \(organization)",
                        "Commande-1, 2 et 3 : \(overview), \(photos) et \(organization)"
                    ),
                ]
            )
        }
    }
}
