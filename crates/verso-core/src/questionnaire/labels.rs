//! The words of a questionnaire. Its readers are the family, not the person who uses Verso.

pub struct Labels {
    pub language: &'static str,
    /// French puts a space before it.
    pub colon: &'static str,
    pub title: &'static str,
    pub intro: &'static str,
    pub how_on_page: &'static str,
    pub how_on_paper: &'static str,
    pub needs_browser: &'static str,
    pub from: &'static str,
    pub photo: &'static str,
    pub already_named: &'static str,
    pub face: &'static str,
    pub others: &'static str,
    pub when: &'static str,
    pub when_example: &'static str,
    pub place: &'static str,
    pub story: &'static str,
    pub code: &'static str,
    /// Before a line that only Verso reads.
    pub key: &'static str,
    pub save: &'static str,
    pub send: &'static str,
    pub copy: &'static str,
    pub copied: &'static str,
    pub saved: &'static str,
    pub file_name: &'static str,
}

const FRENCH: Labels = Labels {
    language: "fr",
    colon: "\u{a0}:",
    title: "C'est qui ?",
    intro: "Reconnaissez-vous ces photos ? Écrivez ce que vous savez, et laissez le reste vide.",
    how_on_page: "À la fin, enregistrez vos réponses et renvoyez le fichier à la personne qui vous a envoyé cette page. Vos réponses restent sur cet appareil jusque-là.",
    how_on_paper: "Écrivez sur les lignes, ou remplissez à l'écran, enregistrez et renvoyez ce fichier.",
    needs_browser: "Pour répondre, ouvrez ce fichier dans un navigateur comme Safari, Chrome ou Edge.",
    from: "Réponses de",
    photo: "Photo",
    already_named: "Déjà reconnu",
    face: "Visage",
    others: "Autres personnes",
    when: "Quand",
    when_example: "été 1962, vers 1970, 12 mai 1985…",
    place: "Où",
    story: "Histoire",
    code: "Code",
    key: "Pour Verso, ne pas modifier",
    save: "Enregistrer mes réponses",
    send: "Envoyer…",
    copy: "Copier mes réponses",
    copied: "Réponses copiées. Collez-les dans un courriel ou un message.",
    saved: "Fichier enregistré dans vos téléchargements. Renvoyez-le à la personne qui vous a écrit.",
    file_name: "Réponses",
};

const ENGLISH: Labels = Labels {
    language: "en",
    colon: ":",
    title: "Who is it?",
    intro: "Do you recognize these photos? Write what you know, and leave the rest empty.",
    how_on_page: "When you are done, save your answers and send the file back to the person who sent you this page. Until then, your answers stay on this device.",
    how_on_paper: "Write on the lines, or fill this file on screen, save it and send it back.",
    needs_browser: "To answer, open this file in a browser such as Safari, Chrome or Edge.",
    from: "Answers from",
    photo: "Photo",
    already_named: "Already known",
    face: "Face",
    others: "Other people",
    when: "When",
    when_example: "summer 1962, circa 1970, May 12, 1985…",
    place: "Where",
    story: "Story",
    code: "Code",
    key: "For Verso, do not change",
    save: "Save my answers",
    send: "Send…",
    copy: "Copy my answers",
    copied: "Answers copied. Paste them in an email or a message.",
    saved: "File saved in your downloads. Send it back to the person who wrote to you.",
    file_name: "Answers",
};

impl Labels {
    pub const ALL: [&'static Self; 2] = [&FRENCH, &ENGLISH];

    pub fn of(language: &str) -> &'static Self {
        if language == "en" {
            &ENGLISH
        } else {
            &FRENCH
        }
    }
}
