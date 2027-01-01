//! Commands of the interface about watched folders, the same in both apps.

use super::actions::SeriesRequest;
use super::restore::RestoreRequest;
use super::inbox::InboxDecision;
use super::model::{Appearance, FolderRule, TextScale};
use super::RuleBook;
use crate::backup::Options;
use crate::naming::{
    same_name, sanitize_prefix, sanitize_separator, CounterScope, MediaFilterMode, RuleTargetMode,
    SpaceIssue, SpaceIssues,
};
use super::timestamp::this_year;
use super::contacts::BirthYearsRequest;
use super::drafts::Draft;
use crate::photo_view::{PhotoView, PhotoViewRequest};
use crate::photo_index::{
    scan_insights,
    analyze_scans, estimate_date, find_event_place, find_events, find_printed_dates, find_shared_place,
    DateEstimate, LifeYears, PrintedDatesChoice, PrintedDatesTrust, ScanAnalysis, SharedPlace,
};
use crate::suggestions::{
    date_problem, shared_date, DateProblem, Settled, SharedDate, SpokenStory, Suggester, TypedDate,
};
use crate::known_places::find_known_places;
use crate::metadata::MediaMetadataDTO;
use crate::safe_file::stays_inside;
use crate::voice;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

pub type Answer = Result<Value, String>;

#[derive(Deserialize)]
struct RuleRequest {
    #[serde(rename = "ruleID")]
    rule_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateRule {
    #[serde(rename = "ruleID")]
    rule_id: String,
    is_enabled: Option<bool>,
    target_mode: Option<RuleTargetMode>,
    custom_prefix: Option<String>,
    separator: Option<String>,
    zero_pad_digits: Option<usize>,
    counter_scope: Option<CounterScope>,
    media_filter: Option<MediaFilterMode>,
    lowercase_extension: Option<bool>,
    include_nested_subfolders: Option<bool>,
    auto_normalize_subfolders: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupRequest {
    #[serde(default)]
    check_everything: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubfolderSettings {
    #[serde(rename = "ruleID")]
    rule_id: String,
    relative_path: String,
    custom_prefix: String,
    is_paused: bool,
    counter_scope_override: Option<CounterScope>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubfolderRequest {
    #[serde(rename = "ruleID")]
    rule_id: String,
    relative_path: String,
}

/// Only what the person changed.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChangedPreferences {
    appearance: Option<Appearance>,
    text_scale: Option<TextScale>,
    high_contrast: Option<bool>,
    checks_for_updates: Option<bool>,
}

/// One subfolder, or all of them.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScopeRequest {
    #[serde(rename = "ruleID")]
    rule_id: String,
    relative_subfolder_path: Option<String>,
    kinds: Option<SpaceIssues>,
}

impl ScopeRequest {
    fn only(&self) -> Option<&str> {
        self.relative_subfolder_path.as_deref()
    }

    fn issues(&self) -> SpaceIssues {
        self.kinds.clone().unwrap_or_else(|| SpaceIssue::ALL.into())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CapitalRequest {
    #[serde(rename = "ruleID")]
    rule_id: String,
    #[serde(default = "yes")]
    sync_filenames: bool,
}

fn yes() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FolderNameRequest {
    #[serde(rename = "ruleID")]
    rule_id: String,
    folder_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PhotoRequest {
    file_path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PhotosRequest {
    file_paths: Vec<String>,
}

#[derive(Deserialize)]
struct PhotoGroups {
    groups: Vec<Vec<PathBuf>>,
}

#[derive(Deserialize)]
struct TextsRequest {
    texts: Vec<String>,
}

#[derive(Deserialize)]
struct TextRequest {
    text: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoryRequest {
    text: String,
    #[serde(default)]
    known_people: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SuggestionsRequest {
    /// An album or a watched folder.
    #[serde(rename = "ruleID")]
    rule_id: String,
    relative_subfolder_path: Option<String>,
    /// The chosen photos, when they are not the whole folder.
    #[serde(default)]
    file_paths: Vec<String>,
    /// The photos that already receive the place of their event.
    #[serde(default)]
    placed_with_event: Vec<String>,
}

#[derive(Serialize)]
struct SharedDetails {
    date: Option<SharedDate>,
    place: Option<SharedPlace>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PhotoDateProblem {
    file_path: String,
    #[serde(flatten)]
    problem: DateProblem,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EventAnswerRequest {
    file_paths: Vec<String>,
    is_same_event: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FindingsRequest {
    /// An album or a watched folder.
    #[serde(rename = "ruleID")]
    rule_id: String,
    relative_subfolder_path: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PrintedDatesAnswer {
    folder_path: PathBuf,
    #[serde(flatten)]
    choice: PrintedDatesChoice,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VoiceRequest {
    file_path: PathBuf,
    #[serde(default)]
    with_sound: bool,
}

/// The recording beside a photo.
#[derive(Serialize)]
struct PhotoVoice {
    path: Option<PathBuf>,
    /// Only when the interface wants to play it.
    sound: Option<String>,
}

/// Without a year, the birth or the death of this person is unknown again.
#[derive(Deserialize)]
struct LifeYear {
    name: String,
    year: Option<i32>,
}

/// The births that the person confirmed together.
#[derive(Deserialize)]
struct LifeYearsRequest {
    people: Vec<LifeYear>,
}

impl LifeYear {
    fn save(&self, years: &mut LifeYears) {
        let key = self.name.trim().to_lowercase();
        match self.year {
            Some(year) => drop(years.insert(key, year)),
            None => drop(years.remove(&key)),
        }
    }
}

/// The photos of an album, or what a smart album looks for.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewAlbum {
    name: String,
    #[serde(default)]
    file_paths: Vec<String>,
    search: Option<Value>,
}

#[derive(Deserialize)]
struct AlbumRequest {
    #[serde(rename = "albumID")]
    id: String,
}

#[derive(Deserialize)]
struct AlbumName {
    #[serde(rename = "albumID")]
    id: String,
    name: String,
}

#[derive(Deserialize)]
struct AlbumPhotos {
    #[serde(rename = "albumID")]
    id: String,
    #[serde(rename = "filePaths")]
    photos: Vec<String>,
}

#[derive(Deserialize)]
struct PrefixRequest {
    #[serde(rename = "ruleID")]
    rule_id: String,
    prefix: String,
}

#[derive(Deserialize)]
struct InboxRequest {
    #[serde(rename = "ruleID")]
    rule_id: String,
    decisions: Vec<InboxDecision>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NameRequest {
    file_path: PathBuf,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MoveRequest {
    #[serde(rename = "ruleID")]
    rule_id: String,
    file_paths: Vec<PathBuf>,
    /// Empty for the watched folder itself.
    relative_path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrashRequest {
    file_paths: Vec<PathBuf>,
}

#[derive(Deserialize)]
struct UndoRequest {
    #[serde(rename = "recordID")]
    record_id: Option<String>,
}

#[derive(Deserialize)]
struct Paused {
    paused: bool,
}

#[derive(Deserialize)]
struct Visible {
    visible: bool,
}

#[derive(Deserialize)]
struct Enabled {
    enabled: bool,
}

#[derive(Deserialize)]
struct Locked {
    locked: bool,
}

#[derive(Deserialize)]
struct Language {
    language: String,
}

pub(crate) fn answer(value: impl Serialize) -> Answer {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

pub(super) fn parse<T: DeserializeOwned>(command: &str, payload: &Value) -> Result<T, String> {
    T::deserialize(payload).map_err(|error| format!("Invalid {command} request: {error}"))
}

impl RuleBook {
    /// Answers a command about watched folders. `None` when the command is about something else.
    pub fn call(&self, command: &str, payload: &Value) -> Option<Answer> {
        /// Reads the request, runs the action, then answers with the new state of the app.
        fn run<T: DeserializeOwned>(
            book: &RuleBook,
            command: &str,
            payload: &Value,
            action: impl FnOnce(T),
        ) -> Answer {
            action(parse(command, payload)?);
            answer(book.snapshot())
        }
        macro_rules! run {
            ($action:expr) => {
                run(self, command, payload, $action)
            };
        }
        macro_rules! preview {
            ($preview:expr) => {
                parse(command, payload).and_then(|request| answer($preview(request)))
            };
        }

        Some(match command {
            "getSnapshot" => answer(self.snapshot()),
            "updateRule" => run!(|r: UpdateRule| self.change_rule(r)),
            "removeRule" => run!(|r: RuleRequest| {
                self.update(|state| state.rules.retain(|rule| rule.id != r.rule_id));
            }),
            "setSubfolderOverride" => run!(|r: SubfolderSettings| self.change_subfolder(r)),
            "removeSubfolderOverride" => run!(|r: SubfolderRequest| self.reset_subfolder(&r)),
            "scanRuleNow" => run!(|r: RuleRequest| self.scan_rule(&r.rule_id)),

            "setGlobalPause" => run!(|r: Paused| {
                self.update(|state| state.is_globally_paused = r.paused);
            }),
            "setShowMenuBarExtra" => run!(|r: Visible| {
                self.update(|state| state.show_menu_bar_extra = r.visible);
            }),
            "setLaunchAtLogin" => run!(|r: Enabled| {
                self.update(|state| state.launch_at_login_enabled = r.enabled);
            }),
            "setLanguage" => run!(|r: Language| {
                let language = if r.language == "en" { "en" } else { "fr" };
                self.update(|state| state.ui_language = language.to_string());
            }),
            "setPreferences" => run!(|r: ChangedPreferences| {
                self.update(|state| {
                    let kept = &mut state.preferences;
                    kept.appearance = r.appearance.unwrap_or(kept.appearance);
                    kept.text_scale = r.text_scale.unwrap_or(kept.text_scale);
                    kept.high_contrast = r.high_contrast.unwrap_or(kept.high_contrast);
                    kept.checks_for_updates =
                        r.checks_for_updates.unwrap_or(kept.checks_for_updates);
                });
            }),
            "viewPhotos" => parse(command, payload)
                .and_then(|r: PhotoViewRequest| answer(self.view_photos(&r)?)),
            "estimatePhotoDate" => parse(command, payload)
                .and_then(|r: PhotoRequest| answer(self.estimate_date(&r.file_path)?)),
            "findEvents" => parse(command, payload).and_then(|r: FindingsRequest| {
                answer(find_events(&self.library.index, &self.known_photos(&r.rule_id, r.relative_subfolder_path.as_deref()))?)
            }),
            "answerEvent" => parse(command, payload).and_then(|r: EventAnswerRequest| {
                answer(self.library.index.answer_event(&r.file_paths, r.is_same_event)?)
            }),
            "findEventPlace" => parse(command, payload).and_then(|r: PhotosRequest| {
                answer(find_event_place(&self.library.index, &r.file_paths, &self.all_known_photos()?)?)
            }),
            "findSharedDetails" => parse(command, payload).and_then(|r: PhotoGroups| {
                answer(r.groups.into_iter().map(|group| self.shared_details(group)).collect::<Vec<_>>())
            }),
            "readDates" => parse(command, payload).and_then(|r: TextsRequest| {
                let language = self.language();
                answer(r.texts.iter().map(|text| TypedDate::read(text, &language)).collect::<Vec<_>>())
            }),
            "getDrafts" => answer(self.drafts()),
            "saveDraft" => parse(command, payload).and_then(|draft: Draft| answer(self.save_draft(draft)?)),
            "readStory" => parse(command, payload).and_then(|r: StoryRequest| {
                answer(SpokenStory::read(&r.text, &r.known_people, &self.language()))
            }),
            "findKnownPlaces" => parse(command, payload).and_then(|r: TextRequest| answer(find_known_places(&r.text))),
            "suggestPhotoDetails" => parse(command, payload).and_then(|r: SuggestionsRequest| {
                answer(self.suggest(&r, |suggester, _| Ok(suggester.for_photos(&r.file_paths)))?)
            }),
            "suggestFolderDetails" => parse(command, payload).and_then(|r: SuggestionsRequest| {
                answer(self.suggest(&r, |suggester, photos| {
                    Ok(suggester.for_folder(&self.settled(photos, &r.placed_with_event)?))
                })?)
            }),
            "findDateProblems" => parse(command, payload).and_then(|r: FindingsRequest| {
                let lives = self.read(|state| state.lives());
                let photos = self.known_photos(&r.rule_id, r.relative_subfolder_path.as_deref());
                let problems = photos.iter().filter_map(|photo| {
                    Some(PhotoDateProblem { file_path: photo.file_path.clone(), problem: date_problem(photo, &lives)? })
                });
                answer(problems.collect::<Vec<_>>())
            }),
            "findPrintedDates" => parse(command, payload).and_then(|r: FindingsRequest| {
                let (choices, lives) = self.read(|state| (state.printed_dates(), state.lives()));
                let photos = self.known_photos(&r.rule_id, r.relative_subfolder_path.as_deref());
                answer(find_printed_dates(&self.library.index, &photos, &choices, &lives)?)
            }),
            "setPrintedDatesChoice" => run!(|r: PrintedDatesAnswer| self.answer_printed_dates(r)),
            "getPhotoVoice" => parse(command, payload).and_then(|r: VoiceRequest| {
                let path = voice::existing(&r.file_path);
                let sound = path.as_deref().filter(|_| r.with_sound).map(voice::as_data_url);
                answer(PhotoVoice { sound: sound.transpose().map_err(|e| e.to_string())?, path })
            }),
            "removePhotoVoice" => run!(|r: VoiceRequest| self.remove_voice(&r.file_path)),
            "findBirthYears" => parse(command, payload).and_then(|r: BirthYearsRequest| {
                let photos = r.rule_id.as_deref().map_or_else(Vec::new, |rule_id| {
                    self.known_photos(rule_id, r.relative_subfolder_path.as_deref())
                });
                answer(self.find_birth_years(r, &photos)?)
            }),
            "setBirthYears" => run!(|r: LifeYearsRequest| self.update(|state| {
                r.people.iter().for_each(|person| person.save(&mut state.birth_years));
            })),
            "setBirthYear" => run!(|r: LifeYear| self.update(|state| r.save(&mut state.birth_years))),
            "setDeathYear" => run!(|r: LifeYear| self.update(|state| r.save(&mut state.death_years))),
            "createAlbum" => run!(|r: NewAlbum| self.create_album(&r.name, r.file_paths, r.search)),
            "renameAlbum" => run!(|r: AlbumName| self.rename_album(&r.id, &r.name)),
            "removeAlbum" => run!(|r: AlbumRequest| self.remove_album(&r.id)),
            "addPhotosToAlbum" => run!(|r: AlbumPhotos| self.add_to_album(&r.id, r.photos)),
            "removePhotosFromAlbum" => run!(|r: AlbumPhotos| self.remove_from_album(&r.id, &r.photos)),
            "getBackupStatus" => answer(self.backup_report()),
            "startBackup" => parse(command, payload).and_then(|r: BackupRequest| {
                answer(self.start_backup(r.check_everything)?)
            }),
            "setBackupOptions" => parse(command, payload)
                .and_then(|options: Options| answer(self.set_backup_options(options)?)),
            "stopBackup" => answer(self.stop_backup()),
            "findLostPhotos" => self.lost_photos().and_then(answer),
            "restorePhotos" => parse(command, payload)
                .and_then(|r: RestoreRequest| answer(self.restore_photos(&r)?)),
            "restoreSettings" => self.restore_settings().and_then(answer),
            "getContactList" => answer(self.contact_list()),
            "getQuestionnaires" => answer(self.questionnaires()),
            "clearContacts" => self.clear_contacts().and_then(answer),
            "getMasterFilesLocked" => self.master_lock(),
            "setMasterFilesLocked" => parse(command, payload).and_then(|r: Locked| {
                self.protect_originals(r.locked)?;
                self.master_lock()
            }),
            "dismissError" => {
                self.report(None);
                answer(self.snapshot())
            }
            "clearActivity" => {
                self.update(|state| state.hide_activity());
                answer(self.snapshot())
            }

            "previewWhitespaceCleanup" => preview!(|r: ScopeRequest| {
                self.preview_spaces(&r.rule_id, r.only(), &r.issues())
            }),
            "executeWhitespaceCleanup" => run!(|r: ScopeRequest| {
                self.clean_spaces(&r.rule_id, r.only(), &r.issues());
            }),
            "previewSeriesAction" => preview!(|r: SeriesRequest| self.preview_series(&r)),
            "executeSeriesAction" => run!(|r: SeriesRequest| self.change_series(&r)),
            "previewCapitalizeFolders" => preview!(|r: RuleRequest| self.preview_capitals(&r.rule_id)),
            "executeCapitalizeFolders" => run!(|r: CapitalRequest| {
                self.capitalize_folders(&r.rule_id, r.sync_filenames);
            }),
            "previewNumberExisting" => preview!(|r: ScopeRequest| {
                self.preview_numbers(&r.rule_id, r.only())
            }),
            "executeNumberExisting" => run!(|r: ScopeRequest| {
                self.number_existing(&r.rule_id, r.only());
            }),

            "createSubfolder" => run!(|r: FolderNameRequest| {
                self.create_subfolder(&r.rule_id, &r.folder_name);
            }),
            "previewRootInbox" => preview!(|r: RuleRequest| self.inbox_preview(&r.rule_id)),
            "applyRootInboxRouting" => run!(|r: InboxRequest| {
                self.sort_inbox(&r.rule_id, &r.decisions);
            }),
            "addIgnoredRootPrefix" => preview!(|r: PrefixRequest| {
                self.ignore_prefix(&r.rule_id, &r.prefix);
                self.inbox_preview(&r.rule_id)
            }),
            "removeIgnoredRootPrefix" => preview!(|r: PrefixRequest| {
                self.stop_ignoring_prefix(&r.rule_id, &r.prefix);
                self.inbox_preview(&r.rule_id)
            }),

            "renamePhoto" => run!(|r: NameRequest| self.rename_photo(&r.file_path, &r.name)),
            "movePhotos" => run!(|r: MoveRequest| {
                self.move_photos(&r.rule_id, &r.file_paths, &r.relative_path);
            }),
            "trashPhotos" => run!(|r: TrashRequest| self.trash_photos(&r.file_paths)),

            "undoRename" => run!(|r: UndoRequest| {
                self.undo_rename(r.record_id.as_deref().filter(|id| !id.is_empty()));
            }),
            "undoLatestBatch" => {
                self.undo_latest_action();
                answer(self.snapshot())
            }
            _ => return None,
        })
    }

    /// Looks at the photos of every watched folder: the same people can be in several of them.
    fn estimate_date(&self, path: &str) -> Result<Option<DateEstimate>, String> {
        // The person refused it.
        if self.library.index.dismissed()?.contains(&format!("pred_era:{path}")) {
            return Ok(None);
        }
        let (photos, lives) = (self.all_known_photos()?, self.read(|state| state.lives()));
        estimate_date(&self.library.index, path, &photos, &lives, this_year())
    }

    /// What was already read in all the watched folders.
    fn all_known_photos(&self) -> Result<Vec<MediaMetadataDTO>, String> {
        let roots = self.read(|state| {
            let roots = state.rules.iter().map(|rule| rule.root().to_path_buf());
            roots.collect::<Vec<PathBuf>>()
        });
        let folders: Vec<&Path> = roots.iter().map(PathBuf::as_path).collect();
        self.library.index.known_metadata(&folders)
    }

    pub(super) fn language(&self) -> String {
        self.read(|state| state.ui_language.clone())
    }

    /// The date and the place that some chosen photos share.
    fn shared_details(&self, paths: Vec<PathBuf>) -> SharedDetails {
        let files = paths.into_iter().map(|path| (path, String::new())).collect();
        let photos = self.library.recall(files);
        let photos: Vec<&MediaMetadataDTO> = photos.iter().collect();
        SharedDetails { date: shared_date(&photos, &self.language()), place: find_shared_place(&photos) }
    }

    /// Looks at all the photos of a folder: each of them can help the others.
    fn suggest<T>(
        &self,
        request: &SuggestionsRequest,
        find: impl FnOnce(&Suggester, &[MediaMetadataDTO]) -> Result<T, String>,
    ) -> Result<T, String> {
        let photos = self.known_photos(&request.rule_id, request.relative_subfolder_path.as_deref());
        let (choices, lives) = self.read(|state| (state.printed_dates(), state.lives()));
        let insights = scan_insights(&self.library.index, &photos, &choices)?;
        let dismissed = self.library.index.dismissed()?;
        find(&Suggester::new(&photos, &insights, &dismissed, &lives, &self.language()), &photos)
    }

    /// What is proposed with a whole folder or with an event is not proposed a second time.
    fn settled(&self, photos: &[MediaMetadataDTO], placed_with_event: &[String]) -> Result<Settled, String> {
        let (choices, lives) = self.read(|state| (state.printed_dates(), state.lives()));
        let mut settled = Settled { placed_with_event: placed_with_event.iter().cloned().collect(), ..Settled::default() };
        for folder in find_printed_dates(&self.library.index, photos, &choices, &lives)? {
            let paths = folder.days.into_iter().flat_map(|day| day.file_paths);
            match folder.trust {
                Some(PrintedDatesTrust::OneByOne) => settled.one_by_one.extend(paths),
                _ => settled.dated_with_folder.extend(paths),
            }
        }
        Ok(settled)
    }

    /// What was already read in the photos of an album or of a folder.
    fn known_photos(&self, rule_id: &str, subfolder: Option<&str>) -> Vec<MediaMetadataDTO> {
        self.library.recall(self.list_media(rule_id, subfolder, true))
    }

    fn view_photos(&self, request: &PhotoViewRequest) -> Result<PhotoView, String> {
        let mut photos =
            self.known_photos(&request.rule_id, request.relative_subfolder_path.as_deref());
        if let Some(among) = &request.among {
            // On Windows, `/` and `\` lead to the same file.
            let among: HashSet<&Path> = among.iter().map(Path::new).collect();
            photos.retain(|photo| among.contains(Path::new(&photo.file_path)));
        }
        // What the scans show only helps to find a word.
        let (choices, language) = self.read(|state| (state.printed_dates(), state.ui_language.clone()));
        let insights = match request.search.text.trim() {
            "" => HashMap::new(),
            _ => scan_insights(&self.library.index, &photos, &choices)?,
        };
        Ok(request.view(&photos, &insights, &language))
    }

    pub fn analyze_scans(&self, photos: &[MediaMetadataDTO]) -> Result<ScanAnalysis, String> {
        analyze_scans(&self.library.index, photos, &self.read(|state| state.printed_dates()))
    }

    fn answer_printed_dates(&self, PrintedDatesAnswer { folder_path, choice }: PrintedDatesAnswer) {
        self.update(|state| {
            let Some((rule, relative)) = state.rule_for_folder(&folder_path) else { return };
            let id = rule.id.clone();
            let Some(rule) = state.rule_mut(&id) else { return };
            if choice == PrintedDatesChoice::default() {
                rule.printed_dates.remove(&relative);
            } else {
                rule.printed_dates.insert(relative, choice);
            }
        });
    }

    fn master_lock(&self) -> Answer {
        Ok(json!({ "masterFilesLocked": self.read(|state| state.master_files_locked) }))
    }

    fn current_files(&self, rule_id: &str, relative: &str) -> Vec<String> {
        let folder = self.rule(rule_id).map(|rule| rule.folder(relative));
        folder.and_then(|folder| super::files::read_folder(&folder).ok()).unwrap_or_default()
    }

    fn change_rule(&self, request: UpdateRule) {
        // Read before the state is locked: a slow disk must not block the rest.
        let files = match request.custom_prefix {
            Some(_) => self.current_files(&request.rule_id, ""),
            None => Vec::new(),
        };
        self.update_rule(&request.rule_id, |rule| {
            fn set<T>(field: &mut T, value: Option<T>) {
                if let Some(value) = value {
                    *field = value;
                }
            }
            if let Some(prefix) = request.custom_prefix {
                rule.change_prefix("", &prefix, files);
            }
            let separator = request.separator.filter(|separator| !separator.is_empty());
            set(&mut rule.is_enabled, request.is_enabled);
            set(&mut rule.target_mode, request.target_mode);
            set(&mut rule.separator, separator.map(|separator| sanitize_separator(&separator)));
            set(&mut rule.zero_pad_digits, request.zero_pad_digits.map(|digits| digits.clamp(1, 6)));
            set(&mut rule.counter_scope, request.counter_scope);
            set(&mut rule.media_filter, request.media_filter);
            set(&mut rule.lowercase_extension, request.lowercase_extension);
            set(&mut rule.include_nested_subfolders, request.include_nested_subfolders);
            set(&mut rule.auto_normalize_subfolders, request.auto_normalize_subfolders);
        });
    }

    fn change_subfolder(&self, request: SubfolderSettings) {
        let relative = request.relative_path.as_str();
        if !stays_inside(relative) {
            return;
        }
        let files = self.current_files(&request.rule_id, relative);
        self.update_rule(&request.rule_id, |rule| {
            rule.change_prefix(relative, &request.custom_prefix, files);
            let settings = rule.override_mut(relative);
            settings.is_paused = request.is_paused;
            settings.counter_scope_override = request.counter_scope_override;
        });
    }

    /// Goes back to the settings of the watched folder. Files already there keep their names.
    fn reset_subfolder(&self, request: &SubfolderRequest) {
        let relative = request.relative_path.as_str();
        let files = self.current_files(&request.rule_id, relative);
        self.update_rule(&request.rule_id, |rule| {
            if rule.override_for(relative).is_none() {
                return;
            }
            rule.protect(relative, files);
            let settings = rule.override_mut(relative);
            settings.custom_prefix.clear();
            settings.is_paused = false;
            settings.counter_scope_override = None;
        });
    }
}

impl FolderRule {
    /// Chooses a prefix, or the name of the folder when it is empty. Files that have the previous
    /// prefix keep their names.
    fn change_prefix(&mut self, relative: &str, prefix: &str, files: Vec<String>) {
        let folder = self.folder(relative);
        let folder_name = folder.file_name().unwrap_or_default().to_string_lossy().to_string();
        let effective = |chosen: &str| {
            let chosen = sanitize_prefix(chosen);
            if chosen.is_empty() { folder_name.clone() } else { chosen }
        };
        let current = if relative.is_empty() {
            self.custom_prefix.clone()
        } else {
            self.override_mut(relative).custom_prefix.clone()
        };
        let (previous, next) = (effective(&current), effective(prefix));
        if !same_name(&previous, &next) {
            self.protect(relative, files);
        }
        let (custom_prefix, known_prefixes) = self.prefixes_mut(relative);
        *custom_prefix = sanitize_prefix(prefix);
        known_prefixes.extend([folder_name, previous, next]);
    }

    /// Uses the prefix given to a series, for the next photos.
    pub fn use_prefix(&mut self, relative: &str, prefix: &str) {
        let folder = self.folder(relative);
        let is_folder_name = folder.file_name().is_some_and(|name| name.to_string_lossy() == prefix);
        let (custom_prefix, known_prefixes) = self.prefixes_mut(relative);
        *custom_prefix = if is_folder_name { String::new() } else { prefix.to_string() };
        known_prefixes.insert(prefix.to_string());
    }
}
