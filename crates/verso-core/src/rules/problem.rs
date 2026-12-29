//! What went wrong in an action, told to the person in their language.

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Problem {
    MasterFilesLocked,
    NotSaved { detail: String },
    RestrictedFolder { path: String },
    NotRenamed { name: String, detail: String },
    NotMoved { name: String, detail: String },
    NotTrashed { name: String, detail: String },
    NotInTrash { name: String },
    VoiceNotKept { name: String, recording: String, detail: String },
    NameNotUsable { name: String },
    NameTaken { name: String },
    PhotoMissing { name: String },
    FolderMissing { name: String },
    FolderExists { name: String },
    FolderNotCreated { name: String, detail: String },
    UndoFileMissing { name: String },
    UndoNameTaken { name: String },
    NotUndone { name: String, detail: String },
    NoBackupFolder,
    BackupDiskMissing { path: String },
    BackupInWatchedFolder { name: String },
    BackupNeedsAttention,
    BackupTooOld,
    BackupBusy,
    RestorePlaceNotUsable,
    NoSavedSettings,
    NotRead { name: String, detail: String },
    NoContacts { name: String },
    NotWritten { name: String, detail: String },
    NoPhotoToAsk,
    TooManyQuestions { most: usize },
    NoAnswers { name: String },
    UnknownQuestionnaire { code: String },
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
            Self::NotTrashed { name, detail } => format!("Could not put {name} in the trash: {detail}"),
            Self::NotInTrash { name } => format!("Verso cannot take {name} out of the trash. Open the trash to put it back."),
            Self::VoiceNotKept { name, recording, detail } => format!("The voice could not be kept beside {name}. The recording is still here: {recording} ({detail})"),
            Self::NameNotUsable { name } => format!("“{name}” cannot be used as a file name."),
            Self::NameTaken { name } => format!("A file named “{name}” already exists in this folder."),
            Self::PhotoMissing { name } => format!("{name} is no longer in a watched folder."),
            Self::FolderMissing { name } => format!("The folder “{name}” no longer exists."),
            Self::FolderExists { name } => format!("Folder “{name}” already exists."),
            Self::FolderNotCreated { name, detail } => format!("Could not create folder “{name}”: {detail}"),
            Self::UndoFileMissing { name } => format!("Cannot undo: {name} no longer exists in that folder."),
            Self::UndoNameTaken { name } => format!("Cannot undo: {name} already exists in that folder."),
            Self::NotUndone { name, detail } => format!("Undo failed for {name}: {detail}"),
            Self::NoBackupFolder => "Choose where to keep the backup first.".into(),
            Self::BackupDiskMissing { path } => format!("The backup disk is not connected: {path}"),
            Self::BackupInWatchedFolder { name } => format!("The backup cannot be in “{name}”, or contain it: Verso watches that folder. Choose another place."),
            Self::BackupNeedsAttention => "The last automatic backup has a problem. See Protection in Settings.".into(),
            Self::BackupTooOld => "The last backup is more than 30 days old. Connect the backup disk, and Verso does the rest.".into(),
            Self::BackupBusy => "The backup is working. Wait until it ends, or stop it.".into(),
            Self::NoSavedSettings => "This backup has no albums or settings. Verso keeps them at the end of each backup.".into(),
            Self::RestorePlaceNotUsable => "Choose a folder that Verso does not watch, outside the backup.".into(),
            Self::NotRead { name, detail } => format!("Could not read {name}: {detail}"),
            Self::NoContacts { name } => format!("Verso found no names in {name}. Export your contacts as a vCard (.vcf) or CSV file."),
            Self::NotWritten { name, detail } => format!("Could not save {name}: {detail}"),
            Self::NoPhotoToAsk => "None of these photos can be opened on this computer.".into(),
            Self::TooManyQuestions { most } => format!("Verso can ask about {most} photos at a time. Choose fewer photos."),
            Self::NoAnswers { name } if name.is_empty() => "Verso found no answers in this text.".into(),
            Self::NoAnswers { name } => format!("Verso found no answers in {name}."),
            Self::UnknownQuestionnaire { code } if code.is_empty() => "The code of the questionnaire is missing. It is at the end of the answers, after “Code”.".into(),
            Self::UnknownQuestionnaire { code } => format!("This copy of Verso does not know the questionnaire {code}. Open the page or the PDF that you sent first, then these answers again."),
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
            Self::NotTrashed { name, detail } => format!("Impossible de mettre {name} à la corbeille : {detail}"),
            Self::NotInTrash { name } => format!("Verso ne peut pas sortir {name} de la corbeille. Ouvrez la corbeille pour le remettre en place."),
            Self::VoiceNotKept { name, recording, detail } => format!("La voix n'a pas pu être gardée à côté de {name}. L'enregistrement est encore ici : {recording} ({detail})"),
            Self::NameNotUsable { name } => format!("« {name} » ne peut pas servir de nom de fichier."),
            Self::NameTaken { name } => format!("Un fichier nommé « {name} » existe déjà dans ce dossier."),
            Self::PhotoMissing { name } => format!("{name} n'est plus dans un dossier surveillé."),
            Self::FolderMissing { name } => format!("Le dossier « {name} » n'existe plus."),
            Self::FolderExists { name } => format!("Le dossier « {name} » existe déjà."),
            Self::FolderNotCreated { name, detail } => format!("Impossible de créer le dossier « {name} » : {detail}"),
            Self::UndoFileMissing { name } => format!("Impossible d'annuler : {name} n'existe plus dans ce dossier."),
            Self::UndoNameTaken { name } => format!("Impossible d'annuler : {name} existe déjà dans ce dossier."),
            Self::NotUndone { name, detail } => format!("Échec de l'annulation pour {name} : {detail}"),
            Self::NoBackupFolder => "Choisissez d'abord où garder la sauvegarde.".into(),
            Self::BackupDiskMissing { path } => format!("Le disque de sauvegarde n'est pas branché : {path}"),
            Self::BackupInWatchedFolder { name } => format!("La sauvegarde ne peut pas être dans « {name} », ni le contenir : Verso surveille ce dossier. Choisissez un autre endroit."),
            Self::BackupNeedsAttention => "La dernière sauvegarde automatique a un problème. Voyez Protection dans les réglages.".into(),
            Self::BackupTooOld => "La dernière sauvegarde date de plus de 30 jours. Branchez le disque de sauvegarde, et Verso s'occupe du reste.".into(),
            Self::BackupBusy => "La sauvegarde travaille. Attendez la fin, ou arrêtez-la.".into(),
            Self::NoSavedSettings => "Cette sauvegarde n'a ni albums ni réglages. Verso les garde à la fin de chaque sauvegarde.".into(),
            Self::RestorePlaceNotUsable => "Choisissez un dossier que Verso ne surveille pas, en dehors de la sauvegarde.".into(),
            Self::NotRead { name, detail } => format!("Impossible de lire {name} : {detail}"),
            Self::NoContacts { name } => format!("Verso n'a trouvé aucun nom dans {name}. Exportez vos contacts dans un fichier vCard (.vcf) ou CSV."),
            Self::NotWritten { name, detail } => format!("Impossible d'enregistrer {name} : {detail}"),
            Self::NoPhotoToAsk => "Aucune de ces photos ne peut être ouverte sur cet ordinateur.".into(),
            Self::TooManyQuestions { most } => format!("Verso peut demander {most} photos à la fois au maximum. Choisissez moins de photos."),
            Self::NoAnswers { name } if name.is_empty() => "Verso n'a trouvé aucune réponse dans ce texte.".into(),
            Self::NoAnswers { name } => format!("Verso n'a trouvé aucune réponse dans {name}."),
            Self::UnknownQuestionnaire { code } if code.is_empty() => "Il manque le code du questionnaire. Il est à la fin des réponses, après « Code ».".into(),
            Self::UnknownQuestionnaire { code } => format!("Ce Verso ne connaît pas le questionnaire {code}. Ouvrez d'abord la page ou le PDF que vous avez envoyé, puis reprenez ces réponses."),
            Self::Other { detail } => detail.clone(),
        }
    }
}
