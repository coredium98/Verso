//! Commands of the interface about watched folders, the same in both apps.

use super::actions::SeriesRequest;
use super::restore::RestoreRequest;
use super::inbox::InboxDecision;
use super::model::{AccentColor, Appearance, FolderRule, TextScale};
use super::RuleBook;
use crate::backup::Options;
use crate::naming::{
    same_name, sanitize_prefix, search_key, sanitize_separator, CounterScope, MediaFilterMode, RuleTargetMode,
    SpaceIssue, SpaceIssues,
};
use super::timestamp::this_year;
use super::contacts::{BirthYearsRequest, ContactLink};
use super::describe::DescribeRequest;
use super::drafts::Draft;
use super::family_answers::ReviewedAnswers;
use super::folder_todo::TodoRequest;
use super::merge::MergeRequest;
use super::photo_apps::{AddedApp, EditorRequest, InstalledApps, ShownApp};
use crate::crop_frame::{CropFrame, FrameRequest};
use crate::introduction::{self, Introduction};
use crate::release::ReleaseRequest;
use crate::photo_view::{FolderSummary, PhotoView, PhotoViewRequest};
use crate::photo_index::{
    analyze_scans, estimate_date, find_event_place, find_shared_place, merge_faces, scan_insights, unnamed_regions, DateEstimate, LifeYears,
    PrintedDatesChoice, ScanAnalysis, SharedPlace,
};
use crate::suggestions::{shared_date, KnownDetails, PhotoSuggestions, SharedDate, SpokenStory, Suggester, TypedDate};
use crate::known_places::find_known_places;
use crate::metadata::{FaceRegion, MediaMetadataDTO};
use crate::safe_file::stays_inside;
use crate::voice;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use unicode_normalization::UnicodeNormalization;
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
    accent_color: Option<AccentColor>,
    text_scale: Option<TextScale>,
    high_contrast: Option<bool>,
    checks_for_updates: Option<bool>,
}

#[derive(Deserialize)]
struct IntroductionRequest {
    /// What the person asks for. Without it: what they have not seen yet.
    page: Option<introduction::Kind>,
}

/// One subfolder, or all of them.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScopeRequest {
    #[serde(rename = "ruleID")]
    rule_id: String,
    relative_subfolder_path: Option<String>,
    kinds: Option<SpaceIssues>,
    /// Only the photos that still have the name that a camera gave.
    #[serde(default)]
    only_camera_names: bool,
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

/// The faces that a photo already has, and the ones that were just found in it.
#[derive(Deserialize)]
struct FacesRequest {
    faces: Vec<FaceRegion>,
    detected: Vec<FaceRegion>,
}

#[derive(Deserialize)]
struct UnclearDate {
    text: String,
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
    /// What the photo says before.
    #[serde(default)]
    photo: KnownDetails,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SuggestionsRequest {
    /// An album or a watched folder.
    #[serde(rename = "ruleID")]
    rule_id: String,
    relative_subfolder_path: Option<String>,
    /// The chosen photos.
    file_paths: Vec<String>,
}

#[derive(Serialize)]
pub(super) struct SharedDetails {
    /// For the album of an event: where and when, or else the name of the folder.
    pub(super) name: String,
    date: Option<SharedDate>,
    place: Option<SharedPlace>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EventAnswerRequest {
    file_paths: Vec<String>,
    is_same_event: bool,
    #[serde(default)]
    completes_last: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RefusedSuggestions {
    keys: Vec<String>,
    #[serde(default)]
    completes_last: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FolderRequest {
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
        // The other spellings of this name are the same person.
        let spelling = search_key(&key);
        years.retain(|name, _| search_key(name) != spelling);
        if let Some(year) = self.year {
            years.insert(key, year);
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
    /// Part of the action just before: one undo then takes both back.
    #[serde(default)]
    completes_last: bool,
}

#[derive(Deserialize)]
struct AlbumRequest {
    #[serde(rename = "albumID")]
    id: String,
}

#[derive(Deserialize)]
struct AlbumSearch {
    #[serde(rename = "albumID")]
    id: String,
    search: Value,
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
struct PersonName {
    name: String,
}

#[derive(Deserialize)]
struct RememberedWord {
    #[serde(rename = "ruleID")]
    rule_id: String,
    word: String,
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
            let request = parse(command, payload)?;
            // An earlier problem is not about this action.
            book.report(None);
            action(request);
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
                self.update(|state| state.stop_watching(&r.rule_id));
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
                    kept.accent_color = r.accent_color.unwrap_or(kept.accent_color);
                    kept.text_scale = r.text_scale.unwrap_or(kept.text_scale);
                    kept.high_contrast = r.high_contrast.unwrap_or(kept.high_contrast);
                    kept.checks_for_updates =
                        r.checks_for_updates.unwrap_or(kept.checks_for_updates);
                });
            }),
            "arrangePhotoApps" => parse(command, payload)
                .and_then(|r: InstalledApps| answer(self.arrange_photo_apps(r))),
            "choosePhotoEditor" => run!(|r: EditorRequest| self.choose_photo_editor(r)),
            "showPhotoApp" => run!(|r: ShownApp| self.show_photo_app(r)),
            "addPhotoApp" => run!(|r: AddedApp| self.add_photo_app(r.app_id)),
            "viewPhotos" => parse(command, payload)
                .and_then(|r: PhotoViewRequest| answer(self.view_photos(&r)?)),
            "estimatePhotoDate" => parse(command, payload)
                .and_then(|r: PhotoRequest| answer(self.estimate_date(&r.file_path)?)),
            "summarizeFolder" => parse(command, payload).and_then(|r: FolderRequest| {
                answer(FolderSummary::of(&self.known_photos(&r.rule_id, r.relative_subfolder_path.as_deref())))
            }),
            "findFolderTodo" => parse(command, payload)
                .and_then(|r: TodoRequest| answer(self.find_folder_todo(r)?)),
            "answerEvent" => parse(command, payload).and_then(|r: EventAnswerRequest| {
                answer(self.answer_event(&r.file_paths, r.is_same_event, r.completes_last)?)
            }),
            "dismissAISuggestions" => parse(command, payload).and_then(|r: RefusedSuggestions| {
                answer(json!({ "dismissedCount": self.refuse(&r.keys, r.completes_last)? }))
            }),
            "restoreSuggestions" => self.restore_suggestions().and_then(|()| answer(self.snapshot())),
            "findEventPlace" => parse(command, payload).and_then(|r: PhotosRequest| {
                answer(find_event_place(&self.library.index, &r.file_paths, &self.all_known_photos()?)?)
            }),
            "findSharedDetails" => parse(command, payload).and_then(|r: PhotoGroups| {
                let groups = r.groups.into_iter().map(|paths| {
                    let photos = self.library.recall(self.with_folders(paths));
                    self.shared_details(&photos.iter().collect::<Vec<_>>())
                });
                answer(groups.collect::<Vec<_>>())
            }),
            "readDates" => parse(command, payload).and_then(|r: TextsRequest| {
                let language = self.language();
                answer(r.texts.iter().map(|text| TypedDate::typed(text, &language)).collect::<Vec<_>>())
            }),
            "readUnclearDate" => parse(command, payload)
                .and_then(|r: UnclearDate| answer(TypedDate::readings(&r.text, &self.language()))),
            "reviewAnswers" => parse(command, payload)
                .and_then(|r: ReviewedAnswers| answer(r.effects(&self.language()))),
            "frameCrop" => parse(command, payload)
                .and_then(|r: FrameRequest| answer(CropFrame::new(&r)?)),
            "mergeFaces" => parse(command, payload)
                .and_then(|r: FacesRequest| answer(merge_faces(r.faces, r.detected))),
            "getIntroduction" => parse(command, payload)
                .and_then(|r: IntroductionRequest| answer(self.introduction(r.page))),
            "introductionSeen" => {
                self.update(|state| state.seen_version = Some(env!("CARGO_PKG_VERSION").to_string()));
                answer(self.snapshot())
            }
            "readRelease" => parse(command, payload).and_then(|r: ReleaseRequest| answer(r.newer())),
            "getDrafts" => answer(self.drafts()),
            "saveDraft" => parse(command, payload).and_then(|draft: Draft| answer(self.save_draft(draft)?)),
            "readStory" => parse(command, payload).and_then(|r: StoryRequest| {
                answer(SpokenStory::read(&r.text, &r.known_people, &self.language()).completing(&r.photo))
            }),
            "getDescriberStatus" => answer(self.describer_status()),
            "downloadDescriber" => answer(self.download_describer()),
            "stopDescriberDownload" => answer(self.stop_describer_download()),
            "removeDescriber" => self.remove_describer().and_then(answer),
            "describePhoto" => parse(command, payload).and_then(|r: DescribeRequest| answer(self.describe_photo(r)?)),
            "stopDescribing" => answer(self.stop_describing()),
            "findKnownPlaces" => parse(command, payload).and_then(|r: TextRequest| answer(find_known_places(&r.text))),
            "suggestPhotoDetails" => parse(command, payload).and_then(|r: SuggestionsRequest| {
                answer(self.suggest_details(&r)?)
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
            "useContacts" => parse(command, payload).and_then(|r: BirthYearsRequest| answer(self.use_contacts(r)?)),
            "getKnownPeople" => answer(self.known_people()),
            "getKnownPerson" => parse(command, payload).and_then(|r: PersonName| answer(self.known_person(&r.name))),
            "linkContact" => run!(|r: ContactLink| self.link_contact(r)),
            "setBirthYears" => run!(|r: LifeYearsRequest| self.update(|state| state.change_years(|state| {
                r.people.iter().for_each(|person| person.save(&mut state.birth_years));
            }))),
            "setBirthYear" => run!(|r: LifeYear| {
                self.update(|state| state.change_years(|state| r.save(&mut state.birth_years)));
            }),
            "setDeathYear" => run!(|r: LifeYear| {
                self.update(|state| state.change_years(|state| r.save(&mut state.death_years)));
            }),
            "createAlbum" => run!(|r: NewAlbum| self.create_album(&r.name, r.file_paths, r.search, r.completes_last)),
            "changeAlbumSearch" => run!(|r: AlbumSearch| self.change_album_search(&r.id, r.search)),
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
                self.preview_numbers(&r.rule_id, r.only(), r.only_camera_names)
            }),
            "executeNumberExisting" => run!(|r: ScopeRequest| {
                self.number_existing(&r.rule_id, r.only(), r.only_camera_names);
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
            "forgetInboxFolder" => run!(|r: RememberedWord| self.forget_inbox_route(&r.rule_id, &r.word)),
            "removeIgnoredRootPrefix" => preview!(|r: PrefixRequest| {
                self.stop_ignoring_prefix(&r.rule_id, &r.prefix);
                self.inbox_preview(&r.rule_id)
            }),

            "renamePhoto" => run!(|r: NameRequest| self.rename_photo(&r.file_path, &r.name)),
            "movePhotos" => run!(|r: MoveRequest| {
                self.move_photos(&r.rule_id, &r.file_paths, &r.relative_path);
            }),
            "trashPhotos" => run!(|r: TrashRequest| self.trash_photos(&r.file_paths)),

            "planDuplicateMerges" => parse(command, payload)
                .and_then(|r: MergeRequest| answer(self.plan_merges(&r))),
            "mergeDuplicates" => run!(|r: MergeRequest| self.merge_duplicates(r)),

            "undoRename" => run!(|r: UndoRequest| {
                self.undo_rename(r.record_id.as_deref().filter(|id| !id.is_empty()));
            }),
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

    pub fn language(&self) -> String {
        self.read(|state| state.ui_language.clone())
    }

    /// Each photo with its place in its watched folder.
    pub(super) fn with_folders(&self, paths: Vec<PathBuf>) -> Vec<(PathBuf, String)> {
        self.read(|state| {
            let folder_of = |path: &Path| Some(state.rule_for_folder(path.parent()?)?.1);
            paths.into_iter().map(|path| (folder_of(&path).unwrap_or_default(), path)).map(|(folder, path)| (path, folder)).collect()
        })
    }

    /// The date and the place that some photos share.
    pub(super) fn shared_details(&self, photos: &[&MediaMetadataDTO]) -> SharedDetails {
        let (date, place) = (shared_date(photos, &self.language()), find_shared_place(photos));
        let town = place.as_ref().filter(|place| place.is_sure).and_then(|place| place.choices[0].closest_name());
        let known: Vec<&str> = town.into_iter().chain(date.as_ref().map(|date| date.display_label.as_str())).collect();
        let folders: HashSet<&str> = photos.iter().map(|photo| photo.relative_folder.as_str()).collect();
        let name = match (known.is_empty(), folders.iter().next()) {
            (false, _) => known.join(", "),
            (true, Some(folder)) if folders.len() == 1 => folder.rsplit('/').next().unwrap_or_default().nfc().collect(),
            _ => String::new(),
        };
        SharedDetails { name, date, place }
    }

    /// Looks at all the photos of the folder: each of them can help the others.
    fn suggest_details(&self, request: &SuggestionsRequest) -> Result<PhotoSuggestions, String> {
        let photos = self.known_photos(&request.rule_id, request.relative_subfolder_path.as_deref());
        let (choices, lives) = self.read(|state| (state.printed_dates(), state.lives()));
        let insights = scan_insights(&self.library.index, &photos, &choices)?;
        let dismissed = self.library.index.dismissed()?;
        let language = self.language();
        let suggester = Suggester::new(&photos, &insights, &dismissed, &lives, &language);
        let mut found = suggester.for_photos(&request.file_paths);
        let single = photos.iter().find(|photo| request.file_paths == [photo.file_path.as_str()]);
        if let Some(photo) = single {
            let unnamed = unnamed_regions(&self.library.index, std::slice::from_ref(photo))?.into_values();
            found.faces = merge_faces(photo.face_regions.clone(), unnamed.flatten().collect());
        }
        Ok(found)
    }

    /// What was already read in the photos of an album or of a folder.
    pub(super) fn known_photos(&self, rule_id: &str, subfolder: Option<&str>) -> Vec<MediaMetadataDTO> {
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
        if request.only_unnumbered {
            let relative = request.relative_subfolder_path.as_deref().unwrap_or_default();
            let unnumbered = self.unnumbered_files(&request.rule_id, relative);
            photos.retain(|photo| unnumbered.contains(Path::new(&photo.file_path)));
        }
        if let Some(slice) = &request.slice {
            let lives = self.read(|state| state.lives());
            let dismissed = self.library.index.dismissed()?;
            photos.retain(|photo| slice.holds(photo, &lives, &dismissed));
        }
        // What the scans show only helps to find a word.
        let (choices, language) = self.read(|state| (state.printed_dates(), state.ui_language.clone()));
        let insights = match request.search.text.trim() {
            "" => HashMap::new(),
            _ => scan_insights(&self.library.index, &photos, &choices)?,
        };
        Ok(request.view(&photos, &insights, &language))
    }

    /// The pages to show. When nobody asks, they only come once.
    fn introduction(&self, asked: Option<introduction::Kind>) -> Option<Introduction> {
        let current = env!("CARGO_PKG_VERSION");
        let (language, seen, is_first) = self.read(|state| {
            let is_used = !state.rules.is_empty() || !state.recent_activity.is_empty();
            let is_first = state.seen_version.is_none() && !is_used;
            (state.ui_language.clone(), state.seen_version.clone(), is_first)
        });
        match asked {
            Some(introduction::Kind::Welcome) => Some(introduction::welcome(&language)),
            Some(introduction::Kind::News) => introduction::news(None, current, &language),
            None if is_first => Some(introduction::welcome(&language)),
            None => introduction::news(seen.as_deref(), current, &language),
        }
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

    /// The files directly in this folder that have no number, as its row counts them.
    fn unnumbered_files(&self, rule_id: &str, relative: &str) -> HashSet<PathBuf> {
        let Some(rule) = self.rule(rule_id).filter(|_| stays_inside(relative) || relative.is_empty()) else {
            return HashSet::new();
        };
        let (folder, files) = (rule.folder(relative), self.current_files(rule_id, relative));
        let numbering = rule.numbering(relative, &files).numbering;
        numbering.unnumbered(&files, []).into_iter().map(|name| folder.join(name)).collect()
    }

    fn change_rule(&self, request: UpdateRule) {
        // Read before the state is locked: a slow disk must not block the rest.
        let files = match request.custom_prefix {
            Some(_) => self.current_files(&request.rule_id, ""),
            None => Vec::new(),
        };
        // Only the photos that come from now on get a number.
        let starts = request.is_enabled == Some(true);
        let rule = self.rule(&request.rule_id).filter(|rule| starts && !rule.is_enabled);
        let folders = rule.map_or_else(Vec::new, |rule| {
            let folders = self.folders_of(&rule, None).into_iter().chain([String::new()]);
            folders.map(|folder| (self.current_files(&rule.id, &folder), folder)).collect()
        });
        self.update_rule(&request.rule_id, |rule| {
            for (names, folder) in folders {
                rule.protect(&folder, names);
            }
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
    /// Chooses a prefix. An empty one, or the one that Verso finds by itself, makes it automatic.
    /// Files that have the previous prefix keep their names.
    fn change_prefix(&mut self, relative: &str, prefix: &str, files: Vec<String>) {
        let folder = self.folder(relative);
        let folder_name = folder.file_name().unwrap_or_default().to_string_lossy().to_string();
        let previous = self.numbering(relative, &files).numbering.prefix;
        self.prefixes_mut(relative).0.clear();
        let automatic = self.numbering(relative, &files).numbering.prefix;
        let chosen = Some(sanitize_prefix(prefix)).filter(|chosen| !chosen.is_empty() && *chosen != automatic);
        let next = chosen.clone().unwrap_or(automatic);
        if !same_name(&previous, &next) {
            self.protect(relative, files);
        }
        let (custom_prefix, known_prefixes) = self.prefixes_mut(relative);
        *custom_prefix = chosen.unwrap_or_default();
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
