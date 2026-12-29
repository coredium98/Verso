import type { UILanguage } from "../types/domain";
import type { TranslationCatalog } from "./types";

/** The texts that name something of the Mac. Windows says them another way. */
type WindowsText =
  | "statusWatching"
  | "showMenuBarExtra"
  | "menuBarIconLabel"
  | "dropFoldersPrompt"
  | "noFoldersBody"
  | "revealInFinder"
  | "copyPathTooltip"
  | "pathCopiedNotice"
  | "toggleSidebarTooltip"
  | "toggleInspectorTooltip"
  | "quickLookAction"
  | "openWithOther"
  | "trashPhotosAction"
  | "trashedPhotosNotice"
  | "voiceRemoveAction"
  | "voiceWillBeReplacedHint"
  | "voiceRemovedNotice"
  | "activityTrashed"
  | "shortcutQuickLook"
  | "subfoldersEmpty"
  | "filterSubfoldersPlaceholder"
  | "undoLastActionTooltip"
  | "inspectorEmpty"
  | "cloudOnlyBadge"
  | "faceModalDetectButton"
  | "faceModalHint"
  | "overviewSuggestionsHeading"
  | "overviewSuggestionsScanning"
  | "overviewSuggestionsNeedNamed"
  | "peopleClusterNamePlaceholder"
  | "exportFormatJpeg"
  | "exportAlignDatesCheckbox"
  | "exportAlignDatesHint";

export const windowsTexts: Record<UILanguage, Pick<TranslationCatalog, WindowsText>> = {
  en: {
    statusWatching: "Watching folders",
    showMenuBarExtra: "Icon near the clock",
    menuBarIconLabel: "Keep Verso near the clock when its window is closed",
    dropFoldersPrompt: "Drop folders from File Explorer to watch them in Verso",
    noFoldersBody:
      "Add a parent collection folder (or drag folders here from File Explorer) so every existing and future subfolder stamps incoming media automatically.",
    revealInFinder: "Show in File Explorer",
    copyPathTooltip: "Copy folder path",
    pathCopiedNotice: "Path copied (paste it in the address bar of File Explorer)",
    toggleSidebarTooltip: "Toggle Sidebar",
    toggleInspectorTooltip: "Toggle Inspector",
    quickLookAction: "Open",
    openWithOther: "Choose another app",
    voiceWillBeReplacedHint:
      "Your voice will stay beside the photo, and the older one will go to the Recycle Bin.",
    voiceRemoveAction: "Move the voice to the Recycle Bin",
    voiceRemovedNotice: "Voice moved to the Recycle Bin. The photo did not change.",
    trashPhotosAction: "Delete",
    trashedPhotosNotice: "Moved {count} photo(s) to the Recycle Bin.",
    activityTrashed: "Moved to the Recycle Bin",
    shortcutQuickLook: "Large view / Open",
    subfoldersEmpty:
      "No subfolders detected yet. Create a subfolder here or in File Explorer and Verso will pick it up automatically.",
    filterSubfoldersPlaceholder: "Filter subfolders… (Ctrl+F)",
    undoLastActionTooltip: "Undo last action (Ctrl+Z)",
    inspectorEmpty: "Select a file (or press Space to open it).",
    cloudOnlyBadge: "Online only",
    faceModalDetectButton: "Detect faces",
    faceModalHint:
      "Click any face to type a name (suggestions from your photos). Drag a circle to reposition it.",
    overviewSuggestionsHeading: "Face Suggestions (Batch Approval)",
    overviewSuggestionsScanning: "Analyzing faces…",
    overviewSuggestionsNeedNamed:
      "Tag at least 1 face on a photo first so Verso can find matching appearances across the folder.",
    peopleClusterNamePlaceholder: "Person's name…",
    exportFormatJpeg: "High-quality JPEG (universal & sharing)",
    exportAlignDatesCheckbox: "Align file date to historical photo date",
    exportAlignDatesHint:
      "Example: a photo dated 1995 will show 1995 in the Date columns of File Explorer.",
  },
  fr: {
    statusWatching: "Surveillance active",
    showMenuBarExtra: "Icône près de l'horloge",
    menuBarIconLabel: "Garder Verso près de l'horloge quand sa fenêtre est fermée",
    dropFoldersPrompt: "Dépose des dossiers depuis l'Explorateur pour les surveiller dans Verso",
    noFoldersBody:
      "Ajoute un dossier parent (ou glisse directement des dossiers ici depuis l'Explorateur) pour que chaque sous-dossier existant ou futur numérote automatiquement les nouveaux médias.",
    revealInFinder: "Afficher dans l'Explorateur",
    copyPathTooltip: "Copier le chemin du dossier",
    pathCopiedNotice: "Chemin copié (colle-le dans la barre d'adresse de l'Explorateur)",
    toggleSidebarTooltip: "Afficher/masquer la barre latérale",
    toggleInspectorTooltip: "Afficher/masquer l'inspecteur",
    quickLookAction: "Ouvrir",
    openWithOther: "Choisir une autre application",
    voiceWillBeReplacedHint:
      "Ta voix sera gardée à côté de la photo, et l'ancienne ira à la Corbeille.",
    voiceRemoveAction: "Mettre la voix à la Corbeille",
    voiceRemovedNotice: "Voix mise à la Corbeille. La photo n'a pas changé.",
    trashPhotosAction: "Supprimer",
    trashedPhotosNotice: "{count} photo(s) mise(s) à la Corbeille.",
    activityTrashed: "Mise à la Corbeille",
    shortcutQuickLook: "Vue agrandie / Ouvrir",
    subfoldersEmpty:
      "Aucun sous-dossier détecté pour l'instant. Crée un sous-dossier ici ou dans l'Explorateur et Verso le prendra en charge automatiquement.",
    filterSubfoldersPlaceholder: "Filtrer les sous-dossiers… (Ctrl+F)",
    undoLastActionTooltip: "Annuler la dernière action (Ctrl+Z)",
    inspectorEmpty: "Sélectionne un fichier (ou appuie sur Espace pour l'ouvrir).",
    cloudOnlyBadge: "En ligne",
    faceModalDetectButton: "Détecter les visages",
    faceModalHint:
      "Clique sur un visage pour écrire son nom (suggestions depuis tes photos). Glisse un cercle pour le déplacer.",
    overviewSuggestionsHeading: "Suggestions de visages (approbation en lot)",
    overviewSuggestionsScanning: "Analyse des visages en cours…",
    overviewSuggestionsNeedNamed:
      "Nomme d'abord au moins 1 visage sur une photo pour que Verso puisse retrouver ses autres apparitions.",
    peopleClusterNamePlaceholder: "Nom de la personne…",
    exportFormatJpeg: "JPEG haute qualité (universel et partage)",
    exportAlignDatesCheckbox: "Aligner la date du fichier sur la date historique de la photo",
    exportAlignDatesHint:
      "Exemple : une photo datée de 1995 affichera 1995 dans les colonnes Date de l'Explorateur.",
  },
};
