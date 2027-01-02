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
    NoMicrophone,
    MicrophoneRefused,
    NothingWritten { detail: String },
    NameNotUsable { name: String },
    NameTaken { name: String },
    PhotoMissing { name: String },
    FolderMissing { name: String },
    FolderExists { name: String },
    FolderNotCreated { name: String, detail: String },
    UndoFileMissing { name: String },
    NotUndone { name: String, detail: String },
    RedoFileMissing { name: String },
    RedoNameTaken { name: String },
    NotRedone { name: String, detail: String },
    NoBackupFolder,
    BackupDiskMissing { path: String },
    BackupInWatchedFolder { name: String },
    BackupNeedsAttention,
    BackupTooOld,
    BackupBusy,
    RestorePlaceNotUsable,
    NoSavedSettings,
    NotRead { name: String, detail: String },
    CopyNotRead { name: String },
    NoContacts { name: String },
    NotWritten { name: String, detail: String },
    NoPhotoToAsk,
    TooManyQuestions { most: usize },
    NoAnswers { name: String },
    UnknownQuestionnaire { code: String },
    NoSpaceForDescriber { missing: u64 },
    DescriberNotDownloaded { detail: String },
    DescriberNotRemoved { detail: String },
    DescriberMissing,
    PhotoNotOpened { name: String },
    NotDescribed { detail: String },
    Other { detail: String },
}

/// The system says "File name too long (os error 63)", always in English on a Mac. The person reads
/// the same thing in their language, without the number.
fn in_plain_words(message: String, is_english: bool) -> String {
    const MARK: &str = " (os error ";
    let Some(mark) = message.find(MARK) else { return message };
    let (before, after) = (&message[..mark], &message[mark + MARK.len()..]);
    let Some((code, rest)) = after.split_once(')') else { return message };
    let start = [": ", "("].iter().filter_map(|sign| before.rfind(sign).map(|at| at + sign.len())).max();
    let words = code.parse().ok().and_then(system_words);
    match (start, words) {
        (start, Some((english, french))) => {
            let words = if is_english { english } else { french };
            format!("{}{words}{rest}", &before[..start.unwrap_or(0)])
        }
        (_, None) => format!("{before}{rest}"),
    }
}

/// The problems that a disk really has, in English and in French. Windows already speaks the
/// language of the person.
fn system_words(code: i32) -> Option<(&'static str, &'static str)> {
    if cfg!(windows) {
        return None;
    }
    Some(match code {
        1 | 13 => ("the computer does not allow it.", "l’ordinateur ne le permet pas."),
        2 => ("it is no longer there.", "il n’est plus là."),
        5 => ("the disk does not answer well.", "le disque ne répond pas bien."),
        28 | 69 => ("the disk is full.", "le disque est plein."),
        30 => ("this disk can only be read.", "ce disque peut seulement être lu."),
        36 | 63 => ("the name is too long.", "le nom est trop long."),
        _ => return None,
    })
}

impl Problem {
    pub fn message(&self, language: &str) -> String {
        let is_english = language == "en";
        in_plain_words(if is_english { self.english() } else { self.french() }, is_english)
    }

    fn english(&self) -> String {
        match self {
            Self::MasterFilesLocked => "Your original files are protected. To change them, turn off “Protect Original Files” in Settings.".into(),
            Self::NotSaved { detail } => format!("Could not save the settings of Verso: {detail}"),
            Self::RestrictedFolder { path } => format!("Verso cannot use this whole folder: {path}. Choose a folder inside it."),
            Self::NotRenamed { name, detail } => format!("Could not rename {name}: {detail}"),
            Self::NotMoved { name, detail } => format!("Could not move {name}: {detail}"),
            Self::NotTrashed { name, detail } => format!("Could not put {name} in the trash: {detail}"),
            Self::NotInTrash { name } => format!("Verso cannot take {name} out of the trash. Open the trash to put it back."),
            Self::VoiceNotKept { name, recording, detail } => format!("The voice could not be kept beside {name}. The recording is still here: {recording} ({detail})"),
            Self::NoMicrophone => "Verso found no microphone. Connect one, then try again.".into(),
            Self::MicrophoneRefused => "Windows keeps Verso away from the microphone. Open Windows Settings, then Privacy & security, then Microphone, and let desktop apps use it.".into(),
            Self::NothingWritten { detail } => format!("Verso could not write what you said: {detail}"),
            Self::NameNotUsable { name } => format!("“{name}” cannot be used as a file name."),
            Self::NameTaken { name } => format!("A file named “{name}” already exists in this folder."),
            Self::PhotoMissing { name } => format!("{name} is no longer in a folder of Verso."),
            Self::FolderMissing { name } => format!("The folder “{name}” no longer exists."),
            Self::FolderExists { name } => format!("Folder “{name}” already exists."),
            Self::FolderNotCreated { name, detail } => format!("Could not create folder “{name}”: {detail}"),
            Self::UndoFileMissing { name } => format!("Cannot undo: {name} no longer exists in that folder."),
            Self::NotUndone { name, detail } => format!("Undo failed for {name}: {detail}"),
            Self::RedoFileMissing { name } => format!("Cannot redo: {name} no longer exists in that folder."),
            Self::RedoNameTaken { name } => format!("Cannot redo: {name} already exists in that folder."),
            Self::NotRedone { name, detail } => format!("Redo failed for {name}: {detail}"),
            Self::NoBackupFolder => "Choose where to keep the backup first.".into(),
            Self::BackupDiskMissing { path } => format!("The backup disk is not connected: {path}"),
            Self::BackupInWatchedFolder { name } => format!("The backup cannot be in “{name}”, or contain it: your photos are there. Choose another place."),
            Self::BackupNeedsAttention => "The last automatic backup has a problem. See Protection in Settings.".into(),
            Self::BackupTooOld => "The last backup is more than 30 days old. Connect the backup disk, and Verso does the rest.".into(),
            Self::BackupBusy => "The backup is working. Wait until it ends, or stop it.".into(),
            Self::NoSavedSettings => "This backup has no albums or settings. Verso keeps them at the end of each backup.".into(),
            Self::RestorePlaceNotUsable => "Choose a folder that is not in Verso, outside the backup.".into(),
            Self::NotRead { name, detail } => format!("Could not read {name}: {detail}"),
            Self::CopyNotRead { name } => format!("Verso could not read what is written in {name}. This photo and its copies stay as they are."),
            Self::NoContacts { name } => format!("Verso found no names in {name}. Export your contacts as a vCard (.vcf) or CSV file."),
            Self::NotWritten { name, detail } => format!("Could not save {name}: {detail}"),
            Self::NoPhotoToAsk => "None of these photos can be opened on this computer.".into(),
            Self::TooManyQuestions { most } => format!("Verso can ask about {most} photos at a time. Choose fewer photos."),
            Self::NoAnswers { name } if name.is_empty() => "Verso found no answers in this text.".into(),
            Self::NoAnswers { name } => format!("Verso found no answers in {name}."),
            Self::UnknownQuestionnaire { code } if code.is_empty() => "The code of the questionnaire is missing. It is at the end of the answers, after “Code”.".into(),
            Self::UnknownQuestionnaire { code } => format!("This copy of Verso does not know the questionnaire {code}. Open the page or the PDF that you sent first, then these answers again."),
            Self::NoSpaceForDescriber { missing } => format!("This disk needs {} GB more free space for the description model.", gigabytes(*missing)),
            Self::DescriberNotDownloaded { detail } => format!("The description model was not downloaded to the end. What is already here stays: try again to continue. ({detail})"),
            Self::DescriberNotRemoved { detail } => format!("The description model could not be removed: {detail}"),
            Self::DescriberMissing => "Download the description model first. It is in Settings.".into(),
            Self::PhotoNotOpened { name } => format!("Verso cannot open {name}."),
            Self::NotDescribed { detail } => format!("Verso could not describe this photo: {detail}"),
            Self::Other { detail } => detail.clone(),
        }
    }

    fn french(&self) -> String {
        match self {
            Self::MasterFilesLocked => "Vos fichiers originaux sont protégés. Pour les modifier, désactivez « Protéger les fichiers originaux » dans les réglages.".into(),
            Self::NotSaved { detail } => format!("Impossible d’enregistrer les réglages de Verso : {detail}"),
            Self::RestrictedFolder { path } => format!("Verso ne peut pas prendre ce dossier en entier : {path}. Choisissez un dossier à l’intérieur."),
            Self::NotRenamed { name, detail } => format!("Impossible de renommer {name} : {detail}"),
            Self::NotMoved { name, detail } => format!("Impossible de déplacer {name} : {detail}"),
            Self::NotTrashed { name, detail } => format!("Impossible de mettre {name} à la corbeille : {detail}"),
            Self::NotInTrash { name } => format!("Verso ne peut pas sortir {name} de la corbeille. Ouvrez la corbeille pour le remettre en place."),
            Self::VoiceNotKept { name, recording, detail } => format!("La voix n’a pas pu être gardée à côté de {name}. L’enregistrement est encore ici : {recording} ({detail})"),
            Self::NoMicrophone => "Verso n’a trouvé aucun micro. Branchez-en un, puis réessayez.".into(),
            Self::MicrophoneRefused => "Windows empêche Verso d’utiliser le micro. Ouvrez les Paramètres de Windows, puis Confidentialité et sécurité, puis Microphone, et laissez les applications de bureau l’utiliser.".into(),
            Self::NothingWritten { detail } => format!("Verso n’a pas pu écrire ce que vous avez dit : {detail}"),
            Self::NameNotUsable { name } => format!("« {name} » ne peut pas servir de nom de fichier."),
            Self::NameTaken { name } => format!("Un fichier nommé « {name} » existe déjà dans ce dossier."),
            Self::PhotoMissing { name } => format!("{name} n’est plus dans un dossier de Verso."),
            Self::FolderMissing { name } => format!("Le dossier « {name} » n’existe plus."),
            Self::FolderExists { name } => format!("Le dossier « {name} » existe déjà."),
            Self::FolderNotCreated { name, detail } => format!("Impossible de créer le dossier « {name} » : {detail}"),
            Self::UndoFileMissing { name } => format!("Impossible d’annuler : {name} n’existe plus dans ce dossier."),
            Self::NotUndone { name, detail } => format!("Échec de l’annulation pour {name} : {detail}"),
            Self::RedoFileMissing { name } => format!("Impossible de rétablir : {name} n’existe plus dans ce dossier."),
            Self::RedoNameTaken { name } => format!("Impossible de rétablir : {name} existe déjà dans ce dossier."),
            Self::NotRedone { name, detail } => format!("Échec du rétablissement pour {name} : {detail}"),
            Self::NoBackupFolder => "Choisissez d’abord où garder la sauvegarde.".into(),
            Self::BackupDiskMissing { path } => format!("Le disque de sauvegarde n’est pas branché : {path}"),
            Self::BackupInWatchedFolder { name } => format!("La sauvegarde ne peut pas être dans « {name} », ni le contenir : vos photos sont là. Choisissez un autre endroit."),
            Self::BackupNeedsAttention => "La dernière sauvegarde automatique a un problème. Voyez Protection dans les réglages.".into(),
            Self::BackupTooOld => "La dernière sauvegarde date de plus de 30 jours. Branchez le disque de sauvegarde, et Verso s’occupe du reste.".into(),
            Self::BackupBusy => "La sauvegarde travaille. Attendez la fin, ou arrêtez-la.".into(),
            Self::NoSavedSettings => "Cette sauvegarde n’a ni albums ni réglages. Verso les garde à la fin de chaque sauvegarde.".into(),
            Self::RestorePlaceNotUsable => "Choisissez un dossier qui n’est pas dans Verso, en dehors de la sauvegarde.".into(),
            Self::NotRead { name, detail } => format!("Impossible de lire {name} : {detail}"),
            Self::CopyNotRead { name } => format!("Verso n’a pas pu lire ce qui est écrit dans {name}. Cette photo et ses copies restent comme elles sont."),
            Self::NoContacts { name } => format!("Verso n’a trouvé aucun nom dans {name}. Exportez vos contacts dans un fichier vCard (.vcf) ou CSV."),
            Self::NotWritten { name, detail } => format!("Impossible d’enregistrer {name} : {detail}"),
            Self::NoPhotoToAsk => "Aucune de ces photos ne peut être ouverte sur cet ordinateur.".into(),
            Self::TooManyQuestions { most } => format!("Verso peut demander {most} photos à la fois au maximum. Choisissez moins de photos."),
            Self::NoAnswers { name } if name.is_empty() => "Verso n’a trouvé aucune réponse dans ce texte.".into(),
            Self::NoAnswers { name } => format!("Verso n’a trouvé aucune réponse dans {name}."),
            Self::UnknownQuestionnaire { code } if code.is_empty() => "Il manque le code du questionnaire. Il est à la fin des réponses, après « Code ».".into(),
            Self::UnknownQuestionnaire { code } => format!("Ce Verso ne connaît pas le questionnaire {code}. Ouvrez d’abord la page ou le PDF que vous avez envoyé, puis reprenez ces réponses."),
            Self::NoSpaceForDescriber { missing } => format!("Il manque {} Go d’espace libre sur ce disque pour le modèle de description.", gigabytes(*missing).replace('.', ",")),
            Self::DescriberNotDownloaded { detail } => format!("Le modèle de description n’a pas été téléchargé jusqu’au bout. Ce qui est déjà là reste : réessayez pour continuer. ({detail})"),
            Self::DescriberNotRemoved { detail } => format!("Le modèle de description n’a pas pu être retiré : {detail}"),
            Self::DescriberMissing => "Téléchargez d’abord le modèle de description. Il est dans les réglages.".into(),
            Self::PhotoNotOpened { name } => format!("Verso ne peut pas ouvrir {name}."),
            Self::NotDescribed { detail } => format!("Verso n’a pas pu décrire cette photo : {detail}"),
            Self::Other { detail } => detail.clone(),
        }
    }
}

/// Never too little: rounded up to a tenth.
fn gigabytes(bytes: u64) -> String {
    format!("{:.1}", bytes.div_ceil(100_000_000) as f64 / 10.0)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn a_problem_of_the_disk_is_told_in_the_language_of_the_person() {
        // A real refusal of the system.
        let folder = std::env::temp_dir().join("a".repeat(300));
        let error = std::fs::create_dir(folder).unwrap_err();
        let problem = Problem::FolderNotCreated { name: "Été".into(), detail: error.to_string() };
        assert_eq!(problem.message("fr"), "Impossible de créer le dossier «\u{a0}Été\u{a0}»\u{a0}: le nom est trop long.");
        assert_eq!(problem.message("en"), "Could not create folder “Été”: the name is too long.");
        let voice = Problem::VoiceNotKept { name: "a".into(), recording: "b".into(), detail: error.to_string() };
        assert!(voice.message("fr").ends_with("b (le nom est trop long.)"));
    }
}
