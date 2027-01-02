import type { SearchSuggestion, SearchToken } from "../utils/photoSearch";

export type MediaKind = "photo" | "video" | "other";
export type RuleTargetMode = "subfolders" | "directFolder";
export type CounterScope = "perPrefix" | "perFolder";
export type MediaFilterMode = "photosAndVideos" | "photosOnly" | "videosOnly" | "allFiles";
export type UILanguage = "fr" | "en";

export interface DetectedSeriesDTO {
  prefix: string;
  separator: string;
  zeroPadDigits: number;
  fileCount: number;
  minNumber: number;
  maxNumber: number;
}

export interface DiscoveredSubfolderDTO {
  relativePath: string;
  folderName: string;
  effectivePrefix: string;
  customPrefix: string;
  detectedPrefix?: string | null;
  isPatternAutoDetected?: boolean;
  isPaused: boolean;
  counterScopeOverride: CounterScope | null;
  knownPrefixes: string[];
  detectedSeries?: DetectedSeriesDTO[];
  mediaFileCount: number;
  /** Changes when a photo comes, leaves or gets another name. */
  filesKey?: string;
  unnumberedFileCount?: number;
  nextSequencePreview: string;
}

export interface FolderRuleDTO {
  id: string;
  folderPath: string;
  folderName: string;
  isEnabled: boolean;
  needsPermission?: boolean;
  targetMode: RuleTargetMode;
  customPrefix: string;
  effectiveDirectPrefix: string;
  directDetectedPrefix?: string | null;
  isDirectPatternAutoDetected?: boolean;
  separator: string;
  zeroPadDigits: number;
  counterScope: CounterScope;
  mediaFilter: MediaFilterMode;
  lowercaseExtension: boolean;
  includeNestedSubfolders: boolean;
  autoNormalizeSubfolders?: boolean;
  knownPrefixes: string[];
  directNextSequencePreview: string;
  /** The photos and the videos of the folder and of its subfolders. */
  photoCount: number;
  rootInboxCount?: number;
  /** Photos that the person leaves at the top of the folder. */
  rootStayingCount?: number;
  /** Where the new photos go by themselves, by the word of their names. Empty for those that stay. */
  rememberedFolders: Record<string, string>;
  /** Same as in a subfolder, for the files directly inside. */
  filesKey?: string;
  discoveredSubfolders: DiscoveredSubfolderDTO[];
  /** The same folders, with the ones between them and the watched folder. */
  folderTree: FolderTreeNodeDTO[];
}

export interface FolderTreeNodeDTO {
  name: string;
  relativePath: string;
  mediaFileCount: number;
  children: FolderTreeNodeDTO[];
}

export interface RenameRecordDTO {
  id: string;
  ruleID: string;
  /** Absent for a rename. `folder` is a folder whose own name changed. */
  kind?: "move" | "trash" | "folder";
  directoryPath: string;
  /** The previous folder, when the file changed folder. */
  originalDirectory?: string;
  originalFilename: string;
  newFilename: string;
  appliedPrefix: string;
  sequenceNumber: number;
  timestamp: string;
  destinationPath: string;
  batchID?: string | null;
}

export interface GPSCoordinateDTO {
  latitude: number;
  longitude: number;
  altitude?: number | null;
}

export interface FaceRegionDTO {
  id: string;
  name: string;
  /** Center of the face, from 0 to 1, from the top left corner of the photo. */
  x: number;
  y: number;
  width: number;
  height: number;
  source: string;
}

/** Questions about photos for the family, as a page to fill, a PDF, or both. */
export interface QuestionnairePayloadDTO {
  filePaths: string[];
  page: boolean;
  pdf: boolean;
  /** Without it, the person chooses the folder. */
  folder?: string;
}

export interface QuestionnaireResultDTO {
  /** Empty when the person chose no folder. */
  files: string[];
  photoCount: number;
  /** Photos that could not be opened, or that are only in the cloud. */
  skippedCount: number;
}

export interface QuestionnaireSummaryDTO {
  code: string;
  createdAt: string;
  photoCount: number;
}

/** Where the answers are. Without any of these, the person chooses a file. */
export interface AnswerSourceDTO {
  filePath?: string;
  text?: string;
  /** The person types what they read on paper. */
  code?: string;
  /** The names that the person already uses. */
  knownPeople?: string[];
}

/** What to write in a photo. Empty texts change nothing. */
export interface AnswerDraftDTO {
  /** The names of the faces, in the order of the question. */
  faces: string[];
  others: string;
  when: string;
  place: string;
  story: string;
}

export interface AnsweredPhotoDTO {
  number: number;
  photo: MediaMetadataDTO;
  /** All the faces of the question. Those without an answer have no name. */
  faces: FaceRegionDTO[];
  /** The names that the photo already gives to these faces. */
  currentNames: string[];
  others: string;
  when: string;
  place: string;
  story: string;
  /** What Verso proposes to write. An answer never replaces what the photo says. */
  draft: AnswerDraftDTO;
}

/** What the answers about a photo would change. */
export interface AnswerEffectDTO {
  /** `null` when Verso cannot read the date: its words then go in the caption. */
  date: TypedDateDTO | null;
  patch: MediaMetadataPatchDTO | null;
}

/** A part of a photo, from 0 to 1, in the rectangle that the photo fills before it turns. */
export interface CropAreaDTO {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A side, a corner or the middle of the frame, moved by a share of the photo. */
export interface CropDragDTO {
  /** -1 for the left side, 1 for the right one. */
  across: -1 | 0 | 1;
  /** -1 for the top, 1 for the bottom. Without any side, the whole frame moves. */
  down: -1 | 0 | 1;
  x: number;
  y: number;
}

export interface CropFrameRequestDTO {
  /** Width divided by height, of the whole photo. */
  photoRatio: number;
  degrees: number;
  /** The proportions to keep, or `null` for any. */
  ratio: number | null;
  /** The largest frame without it. */
  chosen?: CropAreaDTO;
  drag?: CropDragDTO;
}

export interface CropFrameDTO {
  /** What to send again when the photo turns: the frame then grows back. */
  chosen: CropAreaDTO;
  /** What the photo allows now. */
  frame: CropAreaDTO;
}

export interface AnsweredQuestionnaireDTO {
  code: string;
  from: string;
  photos: AnsweredPhotoDTO[];
  /** Answers about photos that are not in the watched folders. */
  missingCount: number;
}

/** Names brought from another service. */
export interface ContactListDTO {
  count: number;
  /** How many say when they were born. */
  birthYearCount: number;
  /** Absent when no file was read. */
  addedCount: number | null;
  /** The birth years that come from a contact. */
  years: Array<{ name: string; year: number; contact: string }>;
  /** How many of them this command added. */
  newYearCount: number;
}

/** A face that waits for a name. */
export interface FaceToNameDTO {
  id: string;
  dismissKey: string;
  filePath: string;
  filename: string;
  relativeFolder: string;
  modifiedAtUnixMs: number;
  /** With the name of the person, when someone is recognized. */
  faceRegion: FaceRegionDTO;
  /** Out of 100: how much it looks like the person, or like the other faces of the group. */
  score: number;
  /** Someone is recognized, and almost surely. */
  isSafe: boolean;
}

/** Faces that look like the same person. */
export interface FaceGroupDTO {
  id: string;
  /** Who it probably is, or `null` when this person has no name yet. */
  personName: string | null;
  photoCount: number;
  /** The copies of one picture are together, the original first. */
  tiles: FaceToNameDTO[][];
}

export interface PeopleAnalysisDTO {
  engineName: string;
  isBiometricModelLoaded: boolean;
  indexedPhotoCount: number;
  totalLocalPhotoCount: number;
  /** First the people that Verso recognizes, then the others. */
  groups: FaceGroupDTO[];
}

export interface VersoIndexStatsDTO {
  indexedPhotoCount: number;
  indexedFaceCount: number;
  dismissedSuggestionCount: number;
  databaseSizeBytes: number;
  activeFaceModel: string;
  /** Windows only: what Verso did with the model that the person added. */
  ownFaceModel?: "absent" | "used" | "refused";
}

export interface AIIndexProgressDTO {
  isIndexing: boolean;
  isPaused: boolean;
  processedCount: number;
  totalCount: number;
  currentFilename?: string | null;
}

/** What a person wrote in a photo. A date is a day, such as `1985-07-01`, when it can be. */
export interface WrittenDetailDTO {
  /** The text of `stars` is a number, and the one of `voice` the name of its photo. */
  kind: "date" | "place" | "person" | "caption" | "stars" | "voice";
  text: string;
}

/** The copies of one photo. The first one of `keep` receives what the others say. */
export interface CopiesToMergeDTO {
  keep: string[];
  leave: string[];
  /** What is right, where the copies contradict each other. */
  answers: WrittenDetailDTO[];
}

export interface MergePlanDTO {
  added: WrittenDetailDTO[];
  /** What nothing can keep. */
  lost: WrittenDetailDTO[];
  /** One detail of each list is right, and only the person knows which one. */
  questions: WrittenDetailDTO[][];
  /** The names of the photos that could not be read. Their group cannot be merged. */
  unread: string[];
  /** A photo that leaves may not be a copy: something moved, or it was taken at another moment. */
  mayDiffer: boolean;
  /** Each photo that leaves has the same picture as one that stays, point for point. */
  isExact: boolean;
  isReady: boolean;
}

export interface DuplicateScanMemberDTO {
  filePath: string;
  filename: string;
  relativeFolder: string;
  fileSizeBytes: number;
  pixelWidth?: number | null;
  pixelHeight?: number | null;
  modifiedAtUnixMs: number;
  isRecommendedMaster: boolean;
  /** Clearly sharper than the other large copies. */
  isSharpest: boolean;
  details: WrittenDetailDTO[];
}

export interface DuplicateScanGroupDTO {
  groupID: string;
  hammingDistance: number;
  members: DuplicateScanMemberDTO[];
}

export interface SimilarPhotoMatchDTO {
  filePath: string;
  filename: string;
  relativeFolder: string;
  similarityPct: number;
  hasDate: boolean;
  hasPlace: boolean;
}

export interface SimilarPhotosResultDTO {
  anchorFilePath: string;
  matches: SimilarPhotoMatchDTO[];
}

export type EventClueID = "scene" | "clothes" | "print" | "date" | "neighbors";

/** Photos that seem to come from the same event. */
export interface EventGroupDTO {
  groupID: string;
  /** In the order of the folder. */
  filePaths: string[];
  /** What most of the photos have in common. */
  clues: EventClueID[];
  /** The person said it is one event. It is back because some photos can receive its place. */
  isConfirmed: boolean;
  place: SharedPlaceDTO | null;
}

/** A place as it can be written in a photo. */
export interface PlaceChoiceDTO {
  gps: GPSCoordinateDTO | null;
  sublocation: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  /** The photos that agree with it. */
  photoCount: number;
}

/** What the photos that have a place can give to the others. */
export interface SharedPlaceDTO {
  /** Never empty. The first one agrees with all the others when `isSure`. */
  choices: PlaceChoiceDTO[];
  /** False when the photos were taken at different places: the person chooses. */
  isSure: boolean;
  /** The photos without any place, the only ones that can receive one. */
  missing: string[];
}

/** The place of the event of some photos. */
export interface EventPlaceDTO {
  isConfirmed: boolean;
  place: SharedPlaceDTO;
}

/** An event, with the name that its album would have. */
export interface NamedEventDTO extends EventGroupDTO {
  /** Empty when nothing tells when or where. */
  name: string;
}

/** The photo that says the most about an event where nobody knows when, or where. */
export interface KeyPhotoDTO {
  /** The easiest photo of the event to recognize. */
  filePath: string;
  event: EventGroupDTO;
  /** No photo of the event has a date. */
  missesDate: boolean;
  /** No photo of the event has a place. */
  missesPlace: boolean;
}

export type DayOrder = "dayFirst" | "monthFirst";

/** Whether the printed dates of a folder can be trusted. */
export type PrintedDatesTrust = "yes" | "no" | "oneByOne";

/** Why a printed date may be wrong. */
export type DateDoubtDTO =
  | { kind: "twoReadings" | "alone" }
  | { kind: "beforeBirth" | "afterDeath"; name: string; year: number };

/** The photos that have the same printed date. */
export interface PrintedDayDTO {
  /** One date, or two when the day and the month can be exchanged: the day first, then the month. */
  datesISO: string[];
  printed: string[];
  filePaths: string[];
  doubts: DateDoubtDTO[];
}

export interface PrintedDatesFolderDTO {
  folderPath: string;
  relativeFolder: string;
  trust: PrintedDatesTrust | null;
  /** `mixed` when two cameras print in two ways. */
  order: DayOrder | "unknown" | "mixed";
  /** Only the person can tell the order, now or in an earlier answer. */
  asksOrder: boolean;
  photoCount: number;
  /** First those to look at, then in the order of time. Empty when the dates are hidden. */
  days: PrintedDayDTO[];
}

export interface DateProofDTO {
  filePath: string;
  modifiedAtUnixMs: number;
  year: number;
  /** Its date is the one that is printed on it. */
  isPrinted: boolean;
}

export interface DateClueDTO {
  kind:
    | "event"
    | "scene"
    | "people"
    | "face"
    | "folder"
    /** The same precise place, in other folders. It never changes the period. */
    | "place"
    | "print"
    | "birth"
    | "death"
    /** Someone in another photo of the event. */
    | "eventBirth"
    | "eventDeath";
  names: string[];
  firstYear: number;
  lastYear: number;
  photoCount: number;
  /** False when this clue points to another period than the others. */
  agrees: boolean;
  proofs: DateProofDTO[];
}

export interface EstimatedPeriodDTO {
  earliestYear: number;
  latestYear: number;
  bestYear: number;
  /** The day of the same event, when a photo of the same scene has one. */
  eventDateISO: string | null;
}

/** What Verso knows of someone. */
export interface KnownPersonDTO extends PersonLifeDTO {
  /** Who it is in the contacts, when the person said so. */
  contact: string | null;
}

export interface PersonLifeDTO {
  name: string;
  birthYear: number | null;
  deathYear: number | null;
  /** The contact that gave the birth year, when the person did not write it. */
  birthContact?: string;
}

/** What Verso understands of a typed date. */
export interface TypedDateDTO {
  precision: "exact" | "monthYear" | "year" | "circa";
  /** What is written in the photo. */
  exifDateString: string;
  displayLabel: string;
}

export interface PlaceSuggestionDTO {
  id: string;
  label: string;
  city: string;
  state: string;
  country: string;
  sublocation?: string;
  /** `null` when only the name is known. */
  latitude: number | null;
  longitude: number | null;
  /** `photo`: the place of another photo. */
  source: "local" | "openstreetmap" | "photo";
}

/** A place of the list, or what the person typed. */
export interface DraftPlaceDTO {
  query: string;
  chosen: PlaceSuggestionDTO | null;
}

/** What the person typed. A field that is absent was not touched. */
export interface TypedFieldsDTO {
  date?: string;
  place?: DraftPlaceDTO;
  people?: string;
  /** Empty, it erases the caption of the photo. */
  caption?: string;
}

/** The text typed for one photo, or for several photos chosen together. */
export interface TypedDraftDTO {
  filePaths: string[];
  /** Without any field, there is nothing to keep. */
  fields: TypedFieldsDTO;
}

/** Why a photo cannot have been taken on its date. */
export type DateProblemDTO =
  | { kind: "future" }
  | { kind: "tooOld" }
  | { kind: "unreadable" }
  | { kind: "beforeBirth" | "afterDeath"; person: PersonLifeDTO };

export interface DateSuggestionDTO {
  filePath: string;
  dateText: string;
  /** The other way to read an unclear printed date: 5 7 94 is July 5 or May 7. */
  otherDateText: string | null;
  displayLabel: string;
  exifDateString: string;
  /** Out of 100. */
  confidence: number;
  source: "printed" | "roll" | "filename" | "folder";
  /** What is printed, or the name of the file or of the folder that tells it. */
  evidence: string;
  roll: string | null;
  dismissKey: string;
}

export interface CaptionSuggestionDTO {
  filePath: string;
  caption: string;
  confidence: number;
  /** Someone wrote it on the back of the photo. */
  isTextOnBack: boolean;
  /** A composed caption is always read before it is accepted. */
  isSafe: boolean;
  dismissKey: string;
}

/** What could fill the empty fields of some chosen photos. */
export interface PhotoSuggestionsDTO {
  date: DateSuggestionDTO | null;
  textOnBack: CaptionSuggestionDTO | null;
  /** The rest is only for one photo. */
  caption: CaptionSuggestionDTO | null;
  rotation: { filePath: string; degrees: number; dismissKey: string } | null;
  dateProblem: DateProblemDTO | null;
  /** To answer that this date is right. Nothing for a date that cannot be read. */
  dateProblemKey: string | null;
  /** The photos just before and after in the folder. */
  neighborDate: { dateText: string; displayLabel: string; filename: string } | null;
  neighborPlace: { place: PlaceSuggestionDTO; filename: string } | null;
  /** Everyone on the photo: the faces that it says, then those that still wait for a name. */
  faces: FaceRegionDTO[];
}

/** Photos of a folder that can receive the same date. */
export interface DateGroupDTO {
  groupID: string;
  title: string;
  /** The roll, when the title does not already say it. */
  otherRoll: string | null;
  date: DateSuggestionDTO;
  /** Almost sure, and the person did not ask to check it alone. */
  isSafe: boolean;
  filePaths: string[];
  dismissKeys: string[];
}

/** Photos of a roll that can receive the place of the others. */
export interface PlaceGroupDTO {
  groupID: string;
  roll: string;
  place: PlaceChoiceDTO;
  /** A photo that has it. */
  evidence: string;
  confidence: number;
  isSafe: boolean;
  filePaths: string[];
  dismissKeys: string[];
}

export interface FolderSuggestionsDTO {
  dates: DateGroupDTO[];
  places: PlaceGroupDTO[];
  captions: CaptionSuggestionDTO[];
}

/** The date that the most photos of a group have. */
export interface SharedDateDTO {
  displayLabel: string;
  exifDateString: string;
  /** The photos without any date. */
  missing: string[];
}

export interface SharedDetailsDTO {
  /** For the album of an event: where and when, or else the name of the folder. */
  name: string;
  date: SharedDateDTO | null;
  place: SharedPlaceDTO | null;
}

/** The birth years that contacts give to someone. The person who uses Verso confirms one. */
export interface BirthProposalDTO {
  name: string;
  /** More than one when several contacts have this name. */
  choices: Array<{ year: number; contact: string }>;
  /** The oldest photo of this person, when it is before one of these births. */
  photoYear: number | null;
}

export interface BirthYearsDTO {
  people: BirthProposalDTO[];
  /** The others, whose birth no contact tells. Those on the most photos come first. */
  unknown: string[];
  /** Those of `unknown` who are in the contacts, without a year of birth. */
  withoutYear: Array<{ name: string; contact: string }>;
  /** The years that the contacts just gave: they are already kept. */
  taken: Array<{ name: string; year: number; contact: string }>;
}

/** Everything that a folder can ask from the person, one row each. */
export type TodoKind =
  | "impossibleDate"
  | "printedDates"
  | "keyPhotos"
  | "sameEvents"
  | "faces"
  | "births"
  | "suggestions"
  | "retouches"
  | "cameraNames";

/** A face, or a whole photo when there is no face to show. */
export interface PortraitDTO {
  filePath: string;
  faceRegion: FaceRegionDTO | null;
}

export interface TodoRowDTO {
  kind: TodoKind;
  /** Each photo counts once, even when several proposals talk about it. */
  photoCount: number;
  picture: PortraitDTO;
  /** It is shown before the person asks for all the rows. */
  isFirst: boolean;
}

/** What a folder asks from the person, and all that the tools of the rows need. */
export interface FolderTodoDTO {
  /** From the most useful one. */
  rows: TodoRowDTO[];
  printedDates: PrintedDatesFolderDTO[];
  /** Those that are hidden or shown one by one. The person can change their mind. */
  answeredPrintedDates: PrintedDatesFolderDTO[];
  /** The photos to date or to locate first, one per event. */
  keyPhotos: KeyPhotoDTO[];
  events: NamedEventDTO[];
  /**
   * Folders where no event is proposed because the order of the photos does not help. Empty text
   * for the folder of the rule itself.
   */
  unclearFolders: string[];
  faces: FaceGroupDTO[];
  births: BirthYearsDTO;
  suggestions: FolderSuggestionsDTO;
  /** How many of the suggestions and of the faces can be accepted together. */
  safeCount: number;
  rotations: Array<{ degrees: number; filePaths: string[] }>;
  faded: Array<{ filePath: string; cast: string }>;
  duplicateGroups: DuplicateScanGroupDTO[];
  /** Photos that still have the name that a camera gave, and what some of them would become. */
  cameraNames: { filePaths: string[]; samples: SeriesRenameSampleDTO[]; dismissKey: string };
}

/** What can be wrong or missing in a photo. */
export type PhotoGap =
  "impossibleDate" | "missingPeople" | "missingDate" | "missingPlace" | "missingStory";

/** A part of a folder, such as the photos of a person or of a year. */
export type FolderSliceDTO =
  | { kind: "person"; name: string }
  | { kind: "year"; year: number }
  | { kind: "decade"; decade: number }
  | { kind: "place"; place: string }
  | { kind: "gap"; gap: PhotoGap };

export interface PersonInFolderDTO {
  name: string;
  photoCount: number;
  portrait: PortraitDTO;
}

/** Photos that were taken near each other. */
export interface MapPinDTO {
  /** The place of its first photo. Empty when it has no name. */
  label: string;
  latitude: number;
  longitude: number;
  filePaths: string[];
}

/** What a folder holds: who, when, where, and how many photos say it. */
export interface FolderSummaryDTO {
  photoCount: number;
  withDate: number;
  withPlace: number;
  withPeople: number;
  withStory: number;
  /** From the oldest. */
  years: Array<{ year: number; photoCount: number }>;
  decades: Array<{ year: number; photoCount: number }>;
  /** From the one with the most photos. The same for the people and the map. */
  places: Array<{ place: string; photoCount: number }>;
  people: PersonInFolderDTO[];
  map: MapPinDTO[];
}

/** Something clear in the photo that belongs to a time of the year. */
export type SeasonSign =
  | "christmas"
  | "halloween"
  /** The months are only given when the photo has a place. */
  | "snow"
  | "snowNovemberToApril"
  | "snowMayToOctober";

export interface DateEstimateDTO {
  filePath: string;
  /** `null` when the clues are missing or too vague. */
  period: EstimatedPeriodDTO | null;
  clues: DateClueDTO[];
  /** The people of the photo, then the others of its event. */
  people: PersonLifeDTO[];
  signs: SeasonSign[];
}

/** What the person said so far. */
export interface StoryProgressDTO {
  transcript: string;
  /** False once the microphone stopped by itself. */
  isListening: boolean;
}

export interface ToldStoryDTO {
  transcript: string;
  isVoiceKept: boolean;
}

/** What a person says about a photo, sorted into its fields. */
export interface SpokenStoryDTO {
  storyText: string;
  dateText: string | null;
  /** The place that was said, when Verso knows its town. */
  place: PlaceSuggestionDTO | null;
  placeText: string | null;
  /** Also the people that the photo already had, when someone was named. */
  people: string[];
  /** The caption that the photo already had, with what the story adds. */
  completedCaption: string | null;
}

/** The model that describes photos. The person downloads it, and can give its space back. */
export interface DescriberStatusDTO {
  isAvailable: boolean;
  isInstalled: boolean;
  isDownloading: boolean;
  sizeBytes: number;
  downloadedBytes: number;
  /** Why the last download ended too early, in the language of the person. */
  problem: string | null;
}

/** What Verso proposes about a photo. Nothing when it is not sure enough. */
export interface PhotoDescriptionDTO {
  caption: string | null;
  /** The caption that the photo already has, with the description after it. */
  completedCaption: string | null;
}

/** The recording beside a photo. */
export interface PhotoVoiceDTO {
  path: string | null;
  /** An address that the page can play, only when it was asked for. */
  sound: string | null;
}

export type PhotoExportFormat = "jpeg" | "original";

export interface PhotoExportPayloadDTO {
  filePaths: string[];
  destinationDirectory?: string | null;
  format: PhotoExportFormat;
  maxDimensionPx?: number | null;
  alignFilesystemDates: boolean;
}

export interface PhotoExportResultDTO {
  exportedCount: number;
  failedCount: number;
  destinationDirectory?: string | null;
  firstError?: string | null;
}

export interface SplitFlatbedScanResultDTO {
  detectedCount: number;
  createdFiles: string[];
  masterPreserved: boolean;
  message?: string | null;
}

export interface PhotoRestorationPreviewDTO {
  filePath: string;
  beforeDataUrl: string;
  afterDataUrl: string;
  detectedCast: string;
}

export interface SaveRestoredCopyResultDTO {
  outputPath: string;
  masterPreserved: boolean;
  updatedItem?: MediaMetadataDTO | null;
}

export type SouvenirBookLayout = "onePerPage" | "twoPerPage" | "mosaicGrid";
export type SouvenirBookTheme = "appleWhite" | "warmLinen" | "museumDark";

export interface SouvenirBookPayloadDTO {
  filePaths: string[];
  title: string;
  subtitle?: string | null;
  layout: SouvenirBookLayout;
  theme?: SouvenirBookTheme;
  language?: UILanguage;
  sortChronologically?: boolean;
  outputPath?: string | null;
}

export interface SouvenirBookResultDTO {
  outputPath?: string | null;
  pageCount: number;
  photoCount: number;
  cancelled: boolean;
}

export interface MediaMetadataDTO {
  filePath: string;
  filename: string;
  mediaKind: MediaKind;
  fileSizeBytes: number;
  pixelWidth?: number | null;
  pixelHeight?: number | null;
  captureDateRaw?: string | null;
  cameraMake?: string | null;
  cameraModel?: string | null;
  gps?: GPSCoordinateDTO | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  sublocation?: string | null;
  caption?: string | null;
  /** From 1 to 5 stars. A favorite has 5. */
  rating?: number | null;
  people?: string[];
  faceRegions?: FaceRegionDTO[];
  relativeFolder?: string;
  modifiedAtUnixMs?: number;
  isCloudEvicted?: boolean;
  metadataLoaded?: boolean;
}

/** Another app that opens photos. */
export interface PhotoAppDTO {
  id: string;
  name: string;
  /** The system opens these photos with it. */
  isDefault: boolean;
  /** It is made to work on photos, rather than only to show them. */
  isForPhotos: boolean;
  /** A small PNG picture, as a data URL. Absent when the system has none. */
  icon?: string;
}

export interface InstalledPhotoAppDTO extends PhotoAppDTO {
  /** It is in the menus. */
  isShown: boolean;
}

/** The apps of this computer that open photos, with what the person decided about them. */
export interface PhotoAppListDTO {
  apps: InstalledPhotoAppDTO[];
  /** The app that edits photos in one click. */
  editorID: string | null;
  /** An app for photos that was not here the last time. It is only told once. */
  newAppID: string | null;
}

export interface MediaMetadataPatchDTO {
  exifDateString?: string | null;
  /** A date the way a person writes it. The core reads it, and refuses a text that is no date. */
  dateText?: string;
  /** A place the way a person writes it. A town that Verso knows also gets its position. */
  placeText?: string;
  gps?: GPSCoordinateDTO | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  sublocation?: string | null;
  caption?: string | null;
  /** Texts to keep after the caption, except those that it already has. */
  addedCaptions?: string[];
  /** From 1 to 5 stars. 0 removes them. */
  rating?: number;
  /** All the stars, or those from before. */
  favorite?: boolean;
  people?: string[] | null;
  /** People to name with the ones that the photo already has. */
  addedPeople?: string[];
  /** Gives another name to someone, in the list and under the faces. */
  personChange?: { from: string; to: string };
  faceRegions?: FaceRegionDTO[] | null;
  /** Faces to add to those of the photo. One at the same place gets the new name. */
  addedFaceRegions?: FaceRegionDTO[];
}

export type PhotoEditErrorCode =
  | "toolMissing"
  | "toolFailed"
  | "fileMissing"
  | "fileLocked"
  | "fileUnreadable"
  | "changedElsewhere"
  | "writeFailed"
  | "verificationFailed"
  | "rotationUnsupported"
  | "invalidValue"
  | "historyUnavailable";

export interface ApplyMetadataBatchResultDTO {
  updatedCount: number;
  failedCount: number;
  /** Technical detail. Prefer `firstErrorCode` for the text shown to the user. */
  firstError?: string | null;
  firstErrorCode?: PhotoEditErrorCode | null;
  canUndoMetadata: boolean;
  updatedItems?: MediaMetadataDTO[];
}

/** What an undo or a redo did. */
export interface ReplayedActionDTO {
  kind: "none" | "rename" | "metadata";
  snapshot?: AppSnapshot | null;
  metadata?: ApplyMetadataBatchResultDTO | null;
}

export interface MediaMetadataBatchEventDTO {
  ruleID: string;
  items: MediaMetadataDTO[];
  isComplete: boolean;
}

export type AppearanceMode = "system" | "light" | "dark";
/** The colours that macOS offers. `system` is the rose of Verso on Windows. */
export type AccentColor =
  "system" | "blue" | "purple" | "pink" | "red" | "orange" | "yellow" | "green" | "graphite";
export type TextScaleMode = "normal" | "large";

/** How a person likes the app to look and behave. */
export interface PreferencesDTO {
  appearance: AppearanceMode;
  accentColor: AccentColor;
  textScale: TextScaleMode;
  highContrast: boolean;
  checksForUpdates: boolean;
}

export type PhotoFilterID = "all" | "missingDate" | "missingPlace" | "incomplete" | "favorites";

/** What a smart album looks for, in every watched folder. */
export interface AlbumSearchDTO {
  text: string;
  tokens: SearchToken[];
  filter: PhotoFilterID;
}

/** Which photos of a folder or of an album to show, and in which order. */
export interface PhotoViewPayload {
  ruleID: string;
  relativeSubfolderPath?: string | null;
  /** Only these photos, such as those of a place on the map. */
  among?: string[] | null;
  /** Only a part of the folder, such as the photos of a person. */
  slice?: FolderSliceDTO | null;
  search: AlbumSearchDTO;
  sort: "name" | "date" | "place" | "people" | "rating" | "modified" | "size";
  isDescending: boolean;
  /** Keeps the photos of each subfolder together. */
  groupsFolders: boolean;
}

export interface PhotoViewDTO {
  sections: Array<{ folder: string; filePaths: string[] }>;
  /** How many photos each filter would show. */
  counts: Record<PhotoFilterID, number>;
  suggestions: SearchSuggestion[];
}

export interface AlbumDTO {
  id: string;
  name: string;
  /** `null` for a smart album, whose photos are only known once it is open. */
  photoCount: number | null;
  search: AlbumSearchDTO | null;
  /** Changes with the photos of the album. */
  filesKey: string;
}

/** Where the photos on the screen come from: a watched folder or an album. */
export type PhotoSourceDTO = Pick<
  FolderRuleDTO,
  "id" | "folderName" | "targetMode" | "discoveredSubfolders"
>;

/** Years by lowercase name. */
export type LifeYears = Partial<Record<string, number>>;

/** When people were born and died. */
export type Lives = Pick<AppSnapshot, "birthYears" | "deathYears">;

export interface AppSnapshot {
  version: string;
  isGloballyPaused: boolean;
  launchAtLoginEnabled: boolean;
  showMenuBarExtra: boolean;
  uiLanguage: UILanguage;
  preferences: PreferencesDTO;
  lastError?: string | null;
  rules: FolderRuleDTO[];
  albums: AlbumDTO[];
  birthYears: LifeYears;
  deathYears: LifeYears;
  recentActivity: RenameRecordDTO[];
  /** The files that the next undo of a rename gives back, even when the list was cleared. */
  undoableCount: number;
  steps: ActionStepsDTO;
}

/** What an action did, for the button that offers to undo it. */
export type ActionLabel =
  | "rename"
  | "move"
  | "trash"
  | "merge"
  | "details"
  | "rotate"
  | "createAlbum"
  | "renameAlbum"
  | "changeAlbumSearch"
  | "removeAlbum"
  | "addToAlbum"
  | "removeFromAlbum"
  | "stopWatching"
  | "lifeYears"
  | "answer";

/** The next step back and the next step forward. */
export interface ActionStepsDTO {
  undo: ActionLabel | null;
  /** When the action to undo was done. */
  undoAt?: string | null;
  redo: ActionLabel | null;
}

export interface UpdateRulePayload {
  ruleID: string;
  isEnabled?: boolean;
  targetMode?: RuleTargetMode;
  customPrefix?: string;
  separator?: string;
  zeroPadDigits?: number;
  counterScope?: CounterScope;
  mediaFilter?: MediaFilterMode;
  lowercaseExtension?: boolean;
  includeNestedSubfolders?: boolean;
  autoNormalizeSubfolders?: boolean;
}

export interface SetSubfolderOverridePayload {
  ruleID: string;
  relativePath: string;
  customPrefix: string;
  isPaused: boolean;
  counterScopeOverride: CounterScope | null;
}

export type WhitespaceIssueKind = "leading" | "trailing" | "doubleSpaces";

export interface WhitespaceCleanupSampleDTO {
  originalFilename: string;
  cleanedFilename: string;
}

export interface WhitespaceCategorySummaryDTO {
  kind: WhitespaceIssueKind;
  fileCount: number;
  sample: WhitespaceCleanupSampleDTO;
}

export interface WhitespaceCleanupPreviewDTO {
  totalFiles: number;
  affectedDirectories: number;
  categories?: WhitespaceCategorySummaryDTO[];
  samples: WhitespaceCleanupSampleDTO[];
}

export interface SeriesActionPayload {
  ruleID: string;
  relativeSubfolderPath: string;
  mode: "rename" | "combine";
  sourcePrefix?: string | null;
  sourceSeparator?: string | null;
  targetPrefix: string;
}

export interface SeriesRenameSampleDTO {
  originalFilename: string;
  newFilename: string;
}

export interface SeriesActionPreviewDTO {
  totalFiles: number;
  samples: SeriesRenameSampleDTO[];
}

export interface CapitalizationSampleDTO {
  original: string;
  capitalized: string;
}

export interface CapitalizationPreviewDTO {
  totalFolders: number;
  totalFiles: number;
  folderSamples: CapitalizationSampleDTO[];
  fileSamples: CapitalizationSampleDTO[];
}

export interface NumberExistingPreviewDTO {
  totalFiles: number;
  affectedDirectories: number;
  samples: SeriesRenameSampleDTO[];
}

export interface InboxGroupDTO {
  normalizedKeyword: string;
  displayKeyword: string;
  filenames: string[];
  suggestedExistingSubfolder?: string | null;
  suggestedNewFolderName: string;
  /** The person leaves these photos here. */
  staysHere?: boolean;
}

export interface RootInboxPreviewDTO {
  totalFiles: number;
  groups: InboxGroupDTO[];
  availableSubfolders: string[];
  suggestedNoisePrefix?: string | null;
  ignoredRootPrefixes?: string[];
}

export interface InboxRoutingDecisionDTO {
  normalizedKeyword: string;
  filenames: string[];
  mode: "moveToExisting" | "createAndMove" | "skip";
  targetSubfolder: string;
  rememberRoute: boolean;
}

export interface ApplyInboxRoutingPayload {
  ruleID: string;
  decisions: InboxRoutingDecisionDTO[];
}

export type WorkbenchTab = "overview" | "studio" | "organize";

export type FolderActionID =
  | "scan"
  | "trimSpaces"
  | "capitalizeFolders"
  | "numberExisting"
  | "copyPath"
  | "reveal"
  | "togglePause"
  | "remove";

/** What a dialog does to the names of one subfolder. */
export type SubfolderActionID = "organizeSeries" | "trimSpaces" | "numberExisting";

export interface FolderActionDTO {
  id: FolderActionID;
  title: string;
  isDestructive?: boolean;
}

export type AlbumActionID = "renameAlbum" | "removeAlbum";

export interface AlbumActionDTO {
  id: AlbumActionID;
  title: string;
  isDestructive?: boolean;
}

export interface MasterFilesLockStateDTO {
  masterFilesLocked: boolean;
}

export interface ArchivalInventoryPayloadDTO {
  ruleID?: string | null;
  relativeSubfolderPath?: string | null;
  outputDirectory?: string | null;
}

export interface ArchivalInventoryResultDTO {
  csvPath: string | null;
  jsonPath: string | null;
  photoCount: number;
  cancelled: boolean;
}

/** How far a backup is. */
export interface BackupProgressDTO {
  isChecking: boolean;
  isRestoring: boolean;
  isStopping: boolean;
  doneCount: number;
  totalCount: number;
  doneBytes: number;
  totalBytes: number;
  currentFilename: string | null;
}

/** The second copy of the watched folders. The core writes the notices in the person's language. */
export interface BackupOptionsDTO {
  /** When the disk is connected, then once a day. */
  isAutomatic: boolean;
  /** Photos that are only in the cloud are downloaded one at a time. */
  includesCloud: boolean;
}

export interface BackupStatusDTO extends BackupOptionsDTO {
  folder: string | null;
  /** No copy is kept here, and the person did not say that there is one elsewhere. */
  isMissing: boolean;
  isConnected: boolean;
  progress: BackupProgressDTO | null;
  completedAt: string | null;
  safeCount: number;
  notices: { text: string; files: string[] }[];
  /** The disk has copies, of this computer or of another one. */
  hasCopies: boolean;
  /** What the latest restoration did, in the person's language. */
  restored: string | null;
}

/** Photos of the backup that are not in the watched folders anymore. */
export interface LostPhotosDTO {
  /** The latest first. */
  moments: LostMomentDTO[];
  /** Where the person can look by themselves. */
  earlierFolder: string | null;
}

export interface LostMomentDTO {
  id: string;
  /** The backup that noticed it, in local time. `null` since the latest backup. */
  date: string | null;
  /** Photos that are perhaps already there, edited. The person compares them. */
  isUncertain: boolean;
  count: number;
  /** The first ones only. */
  files: string[];
}

export type IntroductionKind = "welcome" | "news";

export interface IntroductionItemDTO {
  /** The name of an icon. */
  symbol: string;
  title: string;
  text: string;
}

/** The pages that welcome someone, or what is new after an update. */
export interface IntroductionDTO {
  kind: IntroductionKind;
  pages: { title: string; note: string; items: IntroductionItemDTO[] }[];
}
