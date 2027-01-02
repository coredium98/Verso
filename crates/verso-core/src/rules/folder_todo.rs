//! What a folder asks from the person, in one list: the rows, and all that their tools need.

use super::previews::{rename_samples, RenameSample};
use super::contacts::{BirthYears, BirthYearsRequest};
use super::RuleBook;
use crate::metadata::MediaMetadataDTO;
use crate::photo_index::{
    analyze_people, analyze_scans, find_events, find_printed_dates, DuplicateGroup, EventGroup, Events, FaceGroup,
    FaceToName, KeyPhoto, PrintedDatesFolder, PrintedDatesTrust, ScanInsight,
};
use crate::photo_view::{people_of, Portrait};
use crate::suggestions::{open_date_problem, FolderSuggestions, Settled, Suggester};
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::thread;

/// Rows to show before the person asks for all of them.
const FIRST_ROWS: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TodoKind {
    ImpossibleDate,
    PrintedDates,
    KeyPhotos,
    SameEvents,
    Faces,
    Births,
    Suggestions,
    Retouches,
    CameraNames,
}

impl TodoKind {
    const ALL: [Self; 9] = [
        Self::ImpossibleDate,
        Self::PrintedDates,
        Self::KeyPhotos,
        Self::SameEvents,
        Self::Faces,
        Self::Births,
        Self::Suggestions,
        Self::Retouches,
        Self::CameraNames,
    ];

    /// What misleads comes first, then the answers that serve many photos, then what can wait.
    fn level(self) -> u8 {
        match self {
            Self::ImpossibleDate => 1,
            Self::PrintedDates | Self::KeyPhotos | Self::SameEvents | Self::Faces | Self::Births => 2,
            Self::Suggestions => 3,
            Self::Retouches => 4,
            Self::CameraNames => 5,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoRow {
    pub kind: TodoKind,
    /// Each photo counts once, even when several proposals talk about it.
    pub photo_count: usize,
    pub picture: Portrait,
    /// It is shown before the person asks for all the rows.
    pub is_first: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TodoRequest {
    /// The one that the app uses to compare faces.
    face_model: String,
    /// The rows in the order that is already on screen: it does not move while the person works.
    #[serde(default)]
    kept: Vec<TodoKind>,
    #[serde(flatten)]
    births: BirthYearsRequest,
}

/// An event, with the name that its album would have.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NamedEvent {
    /// Empty when nothing tells when or where.
    pub name: String,
    #[serde(flatten)]
    pub event: EventGroup,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RotationGroup {
    /// Clockwise.
    pub degrees: i32,
    pub file_paths: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FadedPhoto {
    pub file_path: String,
    pub cast: String,
}

/// Photos that still have the name that a camera gave, and what some of them would become.
#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CameraNames {
    pub file_paths: Vec<String>,
    pub samples: Vec<RenameSample>,
    pub dismiss_key: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct FolderTodo {
    /// From the most useful one.
    rows: Vec<TodoRow>,
    /// The folders whose printed dates wait for an answer.
    printed_dates: Vec<PrintedDatesFolder>,
    /// Those that are hidden or shown one by one. The person can change their mind.
    answered_printed_dates: Vec<PrintedDatesFolder>,
    key_photos: Vec<KeyPhoto>,
    events: Vec<NamedEvent>,
    /// Folders where no event is proposed, because the order of their photos does not help.
    unclear_folders: Vec<String>,
    faces: Vec<FaceGroup>,
    births: BirthYears,
    suggestions: FolderSuggestions,
    /// How many of the suggestions and of the faces can be accepted together.
    safe_count: usize,
    rotations: Vec<RotationGroup>,
    faded: Vec<FadedPhoto>,
    duplicate_groups: Vec<DuplicateGroup>,
    camera_names: CameraNames,
}

/// At the same level, the row that serves the most photos comes first.
fn order_rows(counts: &HashMap<TodoKind, usize>, kept: &[TodoKind]) -> Vec<TodoKind> {
    let count = |kind: &TodoKind| counts.get(kind).copied().unwrap_or(0);
    let mut found: Vec<TodoKind> = TodoKind::ALL.into_iter().filter(|kind| count(kind) > 0).collect();
    found.sort_by_key(|kind| {
        let place = kept.iter().position(|known| known == kind).unwrap_or(kept.len());
        (place, kind.level(), Reverse(count(kind)))
    });
    found
}

/// A birth year that is asked for stays in sight, even when other rows serve more photos.
fn is_first(place: usize, kind: TodoKind) -> bool {
    place < FIRST_ROWS || kind == TodoKind::Births
}

/// Copies made by the app must not be suggested again.
fn is_own_copy(path: &str) -> bool {
    let path = path.to_lowercase();
    let name = path.rsplit(['/', '\\']).next().unwrap_or_default();
    name.contains("_restored") || name.contains("_crop_")
}

fn rotations_of(photos: &[MediaMetadataDTO], insights: &HashMap<String, ScanInsight>) -> Vec<RotationGroup> {
    let mut groups: BTreeMap<i32, Vec<String>> = BTreeMap::new();
    for photo in photos {
        let degrees = insights.get(&photo.file_path).map_or(0, |insight| insight.suggested_rotation_deg);
        if [90, 180, 270].contains(&degrees) {
            groups.entry(degrees).or_default().push(photo.file_path.clone());
        }
    }
    let groups = groups.into_iter().map(|(degrees, file_paths)| RotationGroup { degrees, file_paths });
    let mut groups: Vec<RotationGroup> = groups.collect();
    groups.sort_by_key(|group| Reverse(group.file_paths.len()));
    groups
}

fn faded_of(photos: &[MediaMetadataDTO], insights: &HashMap<String, ScanInsight>) -> Vec<FadedPhoto> {
    let faded = photos.iter().filter(|photo| !is_own_copy(&photo.file_path)).filter_map(|photo| {
        let cast = insights.get(&photo.file_path)?.detected_color_cast.clone()?;
        let is_faded = ["warm_yellow", "magenta", "faded"].contains(&cast.as_str());
        is_faded.then(|| FadedPhoto { file_path: photo.file_path.clone(), cast })
    });
    faded.collect()
}

/// The photos of a row, each once and in order, with the one to show.
#[derive(Default)]
struct RowPhotos<'a> {
    paths: Vec<&'a str>,
    known: HashSet<&'a str>,
    picture: Option<Portrait>,
}

impl<'a> RowPhotos<'a> {
    fn of(paths: impl IntoIterator<Item = &'a String>) -> Self {
        let mut row = Self::default();
        for path in paths {
            if row.known.insert(path) {
                row.paths.push(path);
            }
        }
        row
    }

    fn with_picture(self, picture: Option<Portrait>) -> Self {
        Self { picture, ..self }
    }
}

impl RuleBook {
    /// Nothing is written in the photos: the person answers each row.
    pub(super) fn find_folder_todo(&self, request: TodoRequest) -> Result<FolderTodo, String> {
        let TodoRequest { face_model, kept, births } = request;
        let rule_id = births.rule_id.clone().unwrap_or_default();
        let subfolder = births.relative_subfolder_path.clone();
        let photos = self.known_photos(&rule_id, subfolder.as_deref());
        // What the contacts say with no doubt is known before the rest is looked at.
        let births = self.find_birth_years(births, &photos)?;
        let index = &self.library.index;
        let find_faces = || {
            // Someone who was named in another folder is not asked about again.
            analyze_people(index, &photos, &self.photos_of_every_folder(), &face_model)
        };
        // The events and the faces take the most time.
        let (events, faces) = thread::scope(|scope| {
            let events = scope.spawn(|| find_events(index, &photos));
            let faces = find_faces();
            (events.join().unwrap_or_else(|_| Err("The events could not be read".into())), faces)
        });
        let (Events { groups, unclear_folders, key_photos }, faces) = (events?, faces?.groups);

        let (choices, lives) = self.read(|state| (state.printed_dates(), state.lives()));
        let scans = analyze_scans(index, &photos, &choices)?;
        let printed = find_printed_dates(index, &photos, &choices, &lives)?;
        let suggestions = {
            let placed = groups.iter().filter_map(|event| event.place.as_ref()).flat_map(|place| &place.missing);
            let settled = settled(&printed, placed.cloned().collect());
            let dismissed = index.dismissed()?;
            Suggester::new(&photos, &scans.insights, &dismissed, &lives, &self.language()).for_folder(&settled)
        };
        let is_answered = |folder: &PrintedDatesFolder| {
            matches!(folder.trust, Some(PrintedDatesTrust::No | PrintedDatesTrust::OneByOne))
        };
        let (answered_printed_dates, printed_dates) = printed.into_iter().partition(is_answered);
        let by_path: HashMap<&str, &MediaMetadataDTO> =
            photos.iter().map(|photo| (photo.file_path.as_str(), photo)).collect();
        let events = groups.into_iter().map(|event| {
            let members: Vec<&MediaMetadataDTO> =
                event.file_paths.iter().filter_map(|path| by_path.get(path.as_str()).copied()).collect();
            NamedEvent { name: self.shared_details(&members).name, event }
        });
        let mut todo = FolderTodo {
            rows: Vec::new(),
            printed_dates,
            answered_printed_dates,
            key_photos,
            events: events.collect(),
            unclear_folders,
            safe_count: safe_count(&faces, &suggestions),
            faces,
            births,
            suggestions,
            rotations: rotations_of(&photos, &scans.insights),
            faded: faded_of(&photos, &scans.insights),
            duplicate_groups: scans.duplicate_groups,
            camera_names: self.find_camera_names(&rule_id, subfolder.as_deref())?,
        };
        let dismissed = index.dismissed()?;
        let impossible = photos.iter().filter(|photo| open_date_problem(photo, &lives, &dismissed).is_some());
        let rows = todo.photos_of_rows(&photos, impossible.map(|photo| &photo.file_path).collect());
        todo.rows = rows_to_show(rows, &kept);
        Ok(todo)
    }

    /// Nothing for a folder where the person wants to keep them.
    pub(super) fn find_camera_names(&self, rule_id: &str, subfolder: Option<&str>) -> Result<CameraNames, String> {
        let Some(rule) = self.rule(rule_id) else { return Ok(CameraNames::default()) };
        let dismiss_key = format!("camera_names:{}", rule.folder(subfolder.unwrap_or_default()).display());
        if self.library.index.dismissed()?.contains(&dismiss_key) {
            return Ok(CameraNames::default());
        }
        let plans = self.plan_numbers(&rule, subfolder, true);
        let paths = plans.iter().flat_map(|plan| {
            let folder = rule.folder(&plan.relative);
            plan.items.iter().map(move |item| folder.join(&item.original_filename).to_string_lossy().to_string())
        });
        Ok(CameraNames {
            file_paths: paths.collect(),
            samples: rename_samples(plans.iter().flat_map(|plan| &plan.items)),
            dismiss_key,
        })
    }
}

/// What is proposed with a whole folder or with an event is not proposed a second time.
fn settled(printed: &[PrintedDatesFolder], placed_with_event: HashSet<String>) -> Settled {
    let mut settled = Settled { placed_with_event, ..Settled::default() };
    for folder in printed {
        let paths = folder.days.iter().flat_map(|day| &day.file_paths).cloned();
        match folder.trust {
            Some(PrintedDatesTrust::OneByOne) => settled.one_by_one.extend(paths),
            _ => settled.dated_with_folder.extend(paths),
        }
    }
    settled
}

fn safe_count(faces: &[FaceGroup], suggestions: &FolderSuggestions) -> usize {
    let FolderSuggestions { dates, places, captions } = suggestions;
    let faces = faces.iter().flat_map(FaceGroup::faces).filter(|face| face.is_safe).count();
    let dates = dates.iter().filter(|group| group.is_safe).map(|group| group.file_paths.len());
    let places = places.iter().filter(|group| group.is_safe).map(|group| group.file_paths.len());
    faces + dates.chain(places).sum::<usize>() + captions.iter().filter(|caption| caption.is_safe).count()
}

impl FolderTodo {
    fn photos_of_rows<'a>(
        &'a self,
        photos: &'a [MediaMetadataDTO],
        impossible: Vec<&'a String>,
    ) -> HashMap<TodoKind, RowPhotos<'a>> {
        let printed = self.printed_dates.iter().flat_map(|folder| &folder.days).flat_map(|day| &day.file_paths);
        // The photos to ask about come first: one of them is the picture of the row.
        let asked = self.key_photos.iter().map(|key| &key.file_path);
        let keys = asked.chain(self.key_photos.iter().flat_map(|key| &key.event.file_paths));
        let faces: Vec<&FaceToName> = self.faces.iter().flat_map(FaceGroup::faces).collect();
        let face = faces.first().map(|face| Portrait {
            file_path: face.file_path.clone(),
            face_region: Some(face.face_region.clone()),
        });
        let without_birth = self.births.names();
        let is_without = |name: &str| without_birth.contains(&name.to_lowercase());
        let of_births = photos.iter().filter(|photo| photo.everyone().iter().any(|name| is_without(name)));
        let portrait = people_of(photos).into_iter().find(|person| is_without(&person.name)).map(|person| person.portrait);
        let FolderSuggestions { dates, places, captions } = &self.suggestions;
        let suggested = dates.iter().flat_map(|group| &group.file_paths)
            .chain(places.iter().flat_map(|group| &group.file_paths))
            .chain(captions.iter().map(|caption| &caption.file_path));
        let retouched = self.rotations.iter().flat_map(|group| &group.file_paths)
            .chain(self.faded.iter().map(|photo| &photo.file_path));
        HashMap::from([
            (TodoKind::ImpossibleDate, RowPhotos::of(impossible)),
            (TodoKind::PrintedDates, RowPhotos::of(printed)),
            (TodoKind::KeyPhotos, RowPhotos::of(keys)),
            (TodoKind::SameEvents, RowPhotos::of(self.events.iter().flat_map(|event| &event.event.file_paths))),
            (TodoKind::Faces, RowPhotos::of(faces.iter().map(|face| &face.file_path)).with_picture(face)),
            (TodoKind::Births, RowPhotos::of(of_births.map(|photo| &photo.file_path)).with_picture(portrait)),
            (TodoKind::Suggestions, RowPhotos::of(suggested)),
            (TodoKind::Retouches, RowPhotos::of(retouched)),
            (TodoKind::CameraNames, RowPhotos::of(&self.camera_names.file_paths)),
        ])
    }
}

fn rows_to_show(mut photos: HashMap<TodoKind, RowPhotos>, kept: &[TodoKind]) -> Vec<TodoRow> {
    let counts = photos.iter().map(|(kind, row)| (*kind, row.paths.len())).collect();
    let mut shown = HashSet::new();
    let rows = order_rows(&counts, kept).into_iter().enumerate().filter_map(|(place, kind)| {
        let RowPhotos { paths, picture, .. } = photos.remove(&kind)?;
        // Not the photo of another row, when there is a choice.
        let path = paths.iter().find(|path| !shown.contains(**path)).or(paths.first())?;
        let picture = picture.unwrap_or_else(|| {
            shown.insert(path.to_string());
            Portrait { file_path: path.to_string(), face_region: None }
        });
        Some(TodoRow { kind, photo_count: paths.len(), picture, is_first: is_first(place, kind) })
    });
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::TodoKind::*;
    use super::*;

    fn order(counts: &[(TodoKind, usize)], kept: &[TodoKind]) -> Vec<TodoKind> {
        order_rows(&counts.iter().copied().collect(), kept)
    }

    #[test]
    fn starts_with_mistakes_then_with_the_answer_that_serves_the_most_photos() {
        let counts = [
            (ImpossibleDate, 1),
            (PrintedDates, 12),
            (KeyPhotos, 30),
            (SameEvents, 40),
            (Faces, 25),
            (Births, 3),
            (Suggestions, 300),
            (Retouches, 500),
            (CameraNames, 900),
        ];
        let rows = [
            ImpossibleDate, SameEvents, KeyPhotos, Faces, PrintedDates, Births, Suggestions, Retouches, CameraNames,
        ];
        assert_eq!(order(&counts, &[]), rows);
        assert_eq!(order(&[(Faces, 0)], &[]), []);
    }

    #[test]
    fn the_rows_on_screen_do_not_move_while_the_person_works() {
        let kept = [SameEvents, Faces, Suggestions];
        // The events are done, the faces have fewer photos than before, and an old date was found.
        let counts = [(ImpossibleDate, 2), (Faces, 1), (PrintedDates, 90), (Suggestions, 8)];
        assert_eq!(order(&counts, &kept), [Faces, Suggestions, ImpossibleDate, PrintedDates]);
        // An undo brings a row back to its place.
        assert_eq!(order(&[&counts[..], &[(SameEvents, 4)]].concat(), &kept)[0], SameEvents);
    }

    #[test]
    fn shows_five_rows_and_always_the_birth_years() {
        let first = |place, kind| is_first(place, kind);
        assert!(first(4, Faces) && !first(5, Faces) && first(5, Births));
    }

    #[test]
    fn each_row_shows_its_own_picture_when_it_can() {
        let paths = ["/a.jpg", "/b.jpg"].map(String::from);
        let rows = HashMap::from([
            (KeyPhotos, RowPhotos::of([&paths[0], &paths[1], &paths[0]])),
            (Suggestions, RowPhotos::of(&paths)),
            (Retouches, RowPhotos::of([&paths[0]])),
        ]);
        let rows = rows_to_show(rows, &[]);
        let shown: Vec<(usize, &str)> =
            rows.iter().map(|row| (row.photo_count, row.picture.file_path.as_str())).collect();
        assert_eq!(shown, [(2, "/a.jpg"), (2, "/b.jpg"), (1, "/a.jpg")]);
    }

    #[test]
    fn the_copies_made_by_verso_are_not_restored_again() {
        assert!(is_own_copy("/Noël/arbre_restored.jpg") && is_own_copy("C:\\Noël\\Scan_Crop_2.jpg"));
        assert!(!is_own_copy("/my_restored photos/arbre.jpg"));
    }
}
