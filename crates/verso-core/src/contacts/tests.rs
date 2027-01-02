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

fn births(found: Vec<Contact>) -> Vec<Option<i32>> {
    found.into_iter().map(|contact| contact.birth_year).collect()
}

#[test]
fn reads_the_birth_year_of_a_card_only_when_it_has_one() {
    for (line, expected) in [
        ("BDAY:1952-04-15", Some(1952)),
        ("BDAY:19520415", Some(1952)),
        ("BDAY;VALUE=date:1952-04-15", Some(1952)),
        ("item1.BDAY:19520415T000000Z", Some(1952)),
        ("BDAY:1952-04-15T10:30:00-05:00", Some(1952)),
        ("BDAY:1952", Some(1952)),
        ("BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-15", None),
        ("BDAY:--04-15", None),
        ("BDAY:--0415", None),
        ("BDAY:---15", None),
        ("BDAY:", None),
        ("BDAY:2999-01-01", None),
        ("ANNIVERSARY:1975-06-21", None),
    ] {
        let card = format!("BEGIN:VCARD\nFN:Louise\n{line}\nEND:VCARD\n");
        assert_eq!(births(vcard::read(&card)), [expected], "{line}");
    }
}

#[test]
fn reads_the_birth_year_of_a_table_in_english_and_in_french() {
    for (header, cell, expected) in [
        ("Birthday", "1952-04-15", Some(1952)),
        ("Birthday", "4/15/1952", Some(1952)),
        ("Anniversaire", "15/04/1952", Some(1952)),
        ("Date de naissance", "15 avril 1952", Some(1952)),
        ("Anniversaire", " --04-15", None),
        ("Birthday", "0/0/00", None),
        // It can be 1952 or 2052 for the next reader: nothing is invented.
        ("Anniversaire", "15/04/52", None),
        ("Anniversary", "1975-06-21", None),
        ("Anniversaire de mariage", "1975-06-21", None),
    ] {
        let table = format!("First Name,{header}\nLouise,{cell}\n");
        assert_eq!(births(csv::read(&table)), [expected], "{header}: {cell}");
    }
}

#[test]
fn a_second_import_completes_the_contacts() {
    let folder = Folder::new();
    let store = folder.0.join("contacts.json");
    // The file of an earlier version has no year.
    fs::write(&store, r#"[{"name":"Louise Tremblay","nickname":"Lou"}]"#).unwrap();
    let contacts = Contacts::new(Some(store.clone()));
    let table = "Name,Nickname,Birthday\nLouise Tremblay,Lou,1952-04-15\nJean Roy,,1930-01-01\n\
        Jean Roy,,1961-01-01\nJean Roy,,\n";
    assert_eq!(folder.import(&contacts, "a.csv", table.as_bytes()), Ok(2));
    assert_eq!(folder.import(&contacts, "a.csv", table.as_bytes()), Ok(0));
    let contacts = Contacts::new(Some(store.clone()));
    assert_eq!((contacts.count(), contacts.birth_year_count()), (3, 3));
    assert_eq!(contacts.search("jean"), ["Jean Roy"]);
    // The day stays in the address book.
    assert!(!fs::read_to_string(store).unwrap().contains("04-15"));
}

#[test]
fn finds_a_birth_by_name_by_nickname_and_by_place_in_the_family() {
    let contact = |name: &str, nickname: &str, birth_year| Contact {
        name: name.into(),
        nickname: nickname.into(),
        birth_year,
    };
    let contacts = [
        contact("Louise Tremblay", "Lou, Mamie Lou", Some(1952)),
        contact("Jean Roy", "", Some(1961)),
        contact("Jean Roy", "", Some(1930)),
        contact("Jean Roy", "Jeannot", Some(1930)),
        contact("Zoé Roy", "", None),
        contact("", "Fred", Some(1604)),
    ];
    let relation = |words: &[&str], name: &str| Relation {
        words: words.iter().map(|word| word.to_string()).collect(),
        name: name.into(),
    };
    let relations = [
        relation(&["Mother", "mère"], "Louise Tremblay"),
        relation(&["Grandfather"], "Jean Roy"),
        relation(&["parrain"], "Jeannot"),
    ];
    let years = |name: &str| -> Vec<i32> {
        find_birth(name, &contacts, &relations).choices.iter().map(|choice| choice.year).collect()
    };
    for name in ["louise tremblay", "Lou", "mamie lou", "Maman", "Mom", "mère"] {
        assert_eq!(years(name), [1952], "{name}");
    }
    assert_eq!(years("Jean Roy"), [1930, 1961]);
    assert_eq!((years("Grand-papa"), years("Parrain")), (vec![1930, 1961], vec![1930]));
    for name in ["Papa", "Zoé Roy", "Fred", "Tremblay", ""] {
        assert!(years(name).is_empty(), "{name}");
    }
    let is_sure = |name: &str| find_birth(name, &contacts, &relations).is_sure;
    assert!(is_sure("Maman") && is_sure("Louise Tremblay") && !is_sure("Jean Roy"));
    // A first name alone, or a second family name, can be someone else: it is only proposed.
    for name in ["Louise", "Louise Roy Tremblay"] {
        assert_eq!((years(name), is_sure(name)), (vec![1952], false), "{name}");
    }
    let without_year = |name: &str| find_birth(name, &contacts, &relations).without_year;
    assert_eq!((without_year("Zoé Roy"), without_year("Maman")), (Some("Zoé Roy".to_string()), None));
    assert_eq!(find_birth("Maman", &contacts, &relations).choices[0].contact, "Louise Tremblay");
}
