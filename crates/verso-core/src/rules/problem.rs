//! What went wrong in an action, told to the person in their language.

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Problem {
    MasterFilesLocked,
    NotSaved { detail: String },
    RestrictedFolder { path: String },
    NotRenamed { name: String, detail: String },
    NotMoved { name: String, detail: String },
    FolderExists { name: String },
    FolderNotCreated { name: String, detail: String },
    UndoFileMissing { name: String },
    UndoNameTaken { name: String },
    NotUndone { name: String, detail: String },
    Other { detail: String },
}

impl Problem {
    pub fn message(&self, language: &str) -> String {
        if language == "en" {
            self.english()
        } else {
            self.french()
        }
    }

    fn english(&self) -> String {
        match self {
            Self::MasterFilesLocked => "Master files lock is enabled. Disable Read-Only Master Protection in Settings to modify original files.".into(),
            Self::NotSaved { detail } => format!("Failed to save Verso settings: {detail}"),
            Self::RestrictedFolder { path } => format!("System or home root folder cannot be watched directly: {path}"),
            Self::NotRenamed { name, detail } => format!("Could not rename {name}: {detail}"),
            Self::NotMoved { name, detail } => format!("Could not move {name}: {detail}"),
            Self::FolderExists { name } => format!("Folder “{name}” already exists."),
            Self::FolderNotCreated { name, detail } => format!("Could not create folder “{name}”: {detail}"),
            Self::UndoFileMissing { name } => format!("Cannot undo: {name} no longer exists in that folder."),
            Self::UndoNameTaken { name } => format!("Cannot undo: {name} already exists in that folder."),
            Self::NotUndone { name, detail } => format!("Undo failed for {name}: {detail}"),
            Self::Other { detail } => detail.clone(),
        }
    }

    fn french(&self) -> String {
        match self {
            Self::MasterFilesLocked => "Le verrouillage des fichiers maîtres est actif. Désactivez la protection lecture seule dans Réglages pour modifier les originaux.".into(),
            Self::NotSaved { detail } => format!("Impossible d'enregistrer les réglages Verso : {detail}"),
            Self::RestrictedFolder { path } => format!("Ce dossier système ou racine ne peut pas être surveillé directement : {path}"),
            Self::NotRenamed { name, detail } => format!("Impossible de renommer {name} : {detail}"),
            Self::NotMoved { name, detail } => format!("Impossible de déplacer {name} : {detail}"),
            Self::FolderExists { name } => format!("Le dossier « {name} » existe déjà."),
            Self::FolderNotCreated { name, detail } => format!("Impossible de créer le dossier « {name} » : {detail}"),
            Self::UndoFileMissing { name } => format!("Impossible d'annuler : {name} n'existe plus dans ce dossier."),
            Self::UndoNameTaken { name } => format!("Impossible d'annuler : {name} existe déjà dans ce dossier."),
            Self::NotUndone { name, detail } => format!("Échec de l'annulation pour {name} : {detail}"),
            Self::Other { detail } => detail.clone(),
        }
    }
}
