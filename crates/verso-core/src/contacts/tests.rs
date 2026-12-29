use super::*;
use crate::safe_file::temporary_sibling;

struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        let folder = temporary_sibling(&std::env::temp_dir().join("contacts"));
        fs::create_dir_all(&folder).unwrap();
        Self(folder)
    }

    fn import(&self, contacts: &Contacts, name: &str, bytes: &[u8]) -> Result<usize, Problem> {
        let file = self.0.join(name);
        fs::write(&file, bytes).unwrap();
        contacts.import(&file)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn names(found: Vec<Contact>) -> Vec<String> {
    found.into_iter().map(|contact| format!("{}|{}", contact.name, contact.nickname)).collect()
}

#[test]
fn reads_the_table_of_google_with_the_columns_it_documents() {
    let table = "Name Prefix,First Name,Middle Name,Last Name,Name Suffix,Nickname,Notes,Email 1 - Label,Email 1 - Value\r\n\
        ,Louise,,Tremblay,,Lou,\"Loves \"\"lakes\"\",\r\nand trees\",* Home,lou@example.com\r\n\
        ,Émile,Joseph,Côté,,,,,\r\n,,,,,,,,only@example.com\r\n";
    assert_eq!(names(csv::read(table)), ["Louise Tremblay|Lou", "Émile Joseph Côté|"]);
}

#[test]
fn reads_a_french_table_whatever_its_separator_and_its_encoding() {
    let table = "Prénom;Nom;Adresse e-mail\nLouise;Lefèvre;a@example.com\nZoé;;\n";
    assert_eq!(names(csv::read(table)), ["Louise Lefèvre|", "Zoé|"]);
    assert_eq!(names(csv::read("Nom\tTéléphone\nTante Lise\t555")), ["Tante Lise|"]);

    let windows: Vec<u8> = table.chars().map(|letter| letter as u32 as u8).collect();
    assert_eq!(decode(&windows), table);
    let utf16: Vec<u8> = table.encode_utf16().flat_map(u16::to_le_bytes).collect();
    assert_eq!(decode(&[&[0xFF, 0xFE][..], &utf16].concat()), table);
    assert_eq!(decode(&[&[0xEF, 0xBB, 0xBF][..], table.as_bytes()].concat()), table);
    assert_eq!(decode(b"C\x9Cur"), "Cœur");
}

#[test]
fn reads_cards_of_every_version() {
    let cards = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Louise Tremblay\r\nN:Tremblay;Louise;;;\r\n\
        item1.NICKNAME:Lou\\, la grande\r\nPHOTO;ENCODING=b:AAAA=\r\nTEL:555\r\nEND:VCARD\r\n\
        BEGIN:VCARD\r\nVERSION:4.0\r\nN:Côté\\;Roy;Émile;Jo\r\n seph;;\r\nEND:VCARD\r\n\
        BEGIN:VCARD\r\nVERSION:2.1\r\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Lef=C3=A8vre;Zo=\r\n=C3=A9;;;\r\nEND:VCARD\r\n\
        BEGIN:VCARD\r\nVERSION:3.0\r\nFN:\r\nEMAIL:a@example.com\r\nEND:VCARD\r\n";
    let expected = ["Louise Tremblay|Lou, la grande", "Émile Joseph Côté;Roy|", "Zoé Lefèvre|"];
    assert_eq!(names(vcard::read(cards)), expected);
}

#[test]
fn keeps_the_names_once_suggests_them_and_forgets_them() {
    let folder = Folder::new();
    let store = folder.0.join("contacts.json");
    let contacts = Contacts::new(Some(store.clone()));
    let card = b"BEGIN:VCARD\nFN:\xC3\x89mile C\xC3\xB4t\xC3\xA9\nTEL:555-1234\nEND:VCARD\n";
    assert_eq!(folder.import(&contacts, "a.vcf", card), Ok(1));
    let table = "First Name,Last Name,Nickname\nemile,cote,\nLouise,Tremblay,Mamie Lou\n";
    assert_eq!(folder.import(&contacts, "b.csv", table.as_bytes()), Ok(1));

    let contacts = Contacts::new(Some(store.clone()));
    assert_eq!((contacts.count(), contacts.search("COTE")), (2, vec!["Émile Côté".to_string()]));
    assert_eq!(contacts.search("mamie"), ["Louise Tremblay", "Mamie Lou"]);
    assert!(contacts.search(" ").is_empty());
    assert!(!fs::read_to_string(&store).unwrap().contains("555"));

    let other = folder.import(&contacts, "c.csv", b"Date,Amount\n2026,12\n");
    assert_eq!(other, Err(Problem::NoContacts { name: "c.csv".into() }));
    contacts.clear().unwrap();
    assert!(!fs::read_to_string(folder.0.join("contacts.backup.json")).unwrap().contains("Lou"));
    assert_eq!(Contacts::new(Some(store)).count(), 0);
}
