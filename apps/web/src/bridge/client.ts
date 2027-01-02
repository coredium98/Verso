import type {
  AIIndexProgressDTO,
  AlbumSearchDTO,
  AnsweredPhotoDTO,
  AnsweredQuestionnaireDTO,
  AnswerEffectDTO,
  AnswerSourceDTO,
  ApplyInboxRoutingPayload,
  ApplyMetadataBatchResultDTO,
  AppSnapshot,
  ArchivalInventoryPayloadDTO,
  ArchivalInventoryResultDTO,
  BackupOptionsDTO,
  BackupStatusDTO,
  DescriberStatusDTO,
  BirthYearsDTO,
  CapitalizationPreviewDTO,
  ContactListDTO,
  CopiesToMergeDTO,
  CropAreaDTO,
  CropFrameDTO,
  CropFrameRequestDTO,
  DateEstimateDTO,
  DayOrder,
  EventPlaceDTO,
  FaceRegionDTO,
  FolderSummaryDTO,
  IntroductionDTO,
  IntroductionKind,
  FolderTodoDTO,
  LostPhotosDTO,
  MasterFilesLockStateDTO,
  MediaMetadataBatchEventDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  MergePlanDTO,
  NumberExistingPreviewDTO,
  PeopleAnalysisDTO,
  PhotoAppDTO,
  PhotoAppListDTO,
  PhotoExportPayloadDTO,
  PhotoExportResultDTO,
  PhotoRestorationPreviewDTO,
  PhotoSuggestionsDTO,
  PhotoViewDTO,
  PhotoViewPayload,
  PhotoDescriptionDTO,
  PhotoVoiceDTO,
  PlaceSuggestionDTO,
  PreferencesDTO,
  PrintedDatesTrust,
  QuestionnairePayloadDTO,
  QuestionnaireResultDTO,
  QuestionnaireSummaryDTO,
  ReplayedActionDTO,
  RootInboxPreviewDTO,
  SaveRestoredCopyResultDTO,
  SeriesActionPayload,
  SeriesActionPreviewDTO,
  SetSubfolderOverridePayload,
  SharedDetailsDTO,
  SimilarPhotosResultDTO,
  SouvenirBookPayloadDTO,
  SouvenirBookResultDTO,
  SpokenStoryDTO,
  SplitFlatbedScanResultDTO,
  TodoKind,
  TypedDateDTO,
  TypedDraftDTO,
  UILanguage,
  UpdateRulePayload,
  VersoIndexStatsDTO,
  WhitespaceCleanupPreviewDTO,
  WhitespaceIssueKind,
  StoryProgressDTO,
  ToldStoryDTO,
  KnownPersonDTO,
} from "../types/domain";

export type BridgeCommandMap = {
  getSnapshot: { payload?: Record<string, never>; result: AppSnapshot };
  pickAndAddFolder: {
    payload?: { targetMode?: "subfolders" | "directFolder" };
    result: AppSnapshot;
  };
  updateRule: { payload: UpdateRulePayload; result: AppSnapshot };
  removeRule: { payload: { ruleID: string }; result: AppSnapshot };
  setSubfolderOverride: { payload: SetSubfolderOverridePayload; result: AppSnapshot };
  removeSubfolderOverride: {
    payload: { ruleID: string; relativePath: string };
    result: AppSnapshot;
  };
  scanRuleNow: { payload: { ruleID: string }; result: AppSnapshot };
  setGlobalPause: { payload: { paused: boolean }; result: AppSnapshot };
  setShowMenuBarExtra: { payload: { visible: boolean }; result: AppSnapshot };
  setLaunchAtLogin: { payload: { enabled: boolean }; result: AppSnapshot };
  setLanguage: { payload: { language: UILanguage }; result: AppSnapshot };
  setPreferences: { payload: Partial<PreferencesDTO>; result: AppSnapshot };
  setWindowTitle: { payload: { title: string }; result: { ok: boolean } };
  inspectMedia: { payload: { filePath: string }; result: MediaMetadataDTO | null };
  listFolderMedia: {
    payload: {
      ruleID: string;
      relativeSubfolderPath?: string | null;
      recursive?: boolean;
      fastOnly?: boolean;
    };
    result: MediaMetadataDTO[];
  };
  viewPhotos: { payload: PhotoViewPayload; result: PhotoViewDTO };
  summarizeFolder: {
    payload: { ruleID: string; relativeSubfolderPath: string | null };
    result: FolderSummaryDTO;
  };
  findFolderTodo: {
    /** `kept` is the order of the rows on screen: it does not move while the person works. */
    payload: { ruleID: string; relativeSubfolderPath: string | null; kept?: TodoKind[] };
    result: FolderTodoDTO;
  };
  applyMetadataBatch: {
    payload: { filePaths: string[]; patch: MediaMetadataPatchDTO; undoGroupID?: string };
    result: ApplyMetadataBatchResultDTO;
  };
  undoMetadataBatch: {
    payload?: Record<string, never>;
    result: ApplyMetadataBatchResultDTO;
  };
  quickLookMedia: { payload: { filePath: string }; result: { ok: boolean } };
  revealInFinder: { payload: { path: string }; result: { ok: boolean } };
  /** The installed apps that open all of these photos, the usual one first. */
  listPhotoApps: { payload: { filePaths: string[] }; result: PhotoAppDTO[] };
  getPhotoApps: { payload: { looksForNew: boolean }; result: PhotoAppListDTO };
  /** `null` means no app. */
  choosePhotoEditor: { payload: { appID: string | null }; result: AppSnapshot };
  showPhotoApp: { payload: { appID: string; isShown: boolean }; result: AppSnapshot };
  /** Without `appID`, the person chooses the app in a window of the system. */
  openPhotosWith: { payload: { filePaths: string[]; appID?: string }; result: { ok: boolean } };
  copyToClipboard: { payload: { text: string }; result: { ok: boolean } };
  clearActivity: { payload?: Record<string, never>; result: AppSnapshot };
  dismissError: { payload?: Record<string, never>; result: AppSnapshot };
  reauthorizeFolder: { payload: { ruleID: string }; result: AppSnapshot };
  previewWhitespaceCleanup: {
    payload: {
      ruleID: string;
      relativeSubfolderPath?: string | null;
      kinds?: WhitespaceIssueKind[];
    };
    result: WhitespaceCleanupPreviewDTO;
  };
  executeWhitespaceCleanup: {
    payload: {
      ruleID: string;
      relativeSubfolderPath?: string | null;
      kinds?: WhitespaceIssueKind[];
    };
    result: AppSnapshot;
  };
  previewSeriesAction: {
    payload: SeriesActionPayload;
    result: SeriesActionPreviewDTO;
  };
  executeSeriesAction: {
    payload: SeriesActionPayload;
    result: AppSnapshot;
  };
  previewCapitalizeFolders: {
    payload: { ruleID: string };
    result: CapitalizationPreviewDTO;
  };
  executeCapitalizeFolders: {
    payload: { ruleID: string; syncFilenames: boolean };
    result: AppSnapshot;
  };
  previewNumberExisting: {
    payload: { ruleID: string; relativeSubfolderPath?: string | null };
    result: NumberExistingPreviewDTO;
  };
  executeNumberExisting: {
    payload: {
      ruleID: string;
      relativeSubfolderPath?: string | null;
      /** Leaves the names that a person chose. */
      onlyCameraNames?: boolean;
    };
    result: AppSnapshot;
  };
  previewRootInbox: {
    payload: { ruleID: string };
    result: RootInboxPreviewDTO;
  };
  createSubfolder: {
    payload: { ruleID: string; folderName: string };
    result: AppSnapshot;
  };
  applyRootInboxRouting: {
    payload: ApplyInboxRoutingPayload;
    result: AppSnapshot;
  };
  addIgnoredRootPrefix: {
    payload: { ruleID: string; prefix: string };
    result: RootInboxPreviewDTO;
  };
  /** The next photos with this word in their name wait for the person again. */
  forgetInboxFolder: { payload: { ruleID: string; word: string }; result: AppSnapshot };
  removeIgnoredRootPrefix: {
    payload: { ruleID: string; prefix: string };
    result: RootInboxPreviewDTO;
  };
  renamePhoto: {
    payload: { filePath: string; name: string };
    result: AppSnapshot;
  };
  movePhotos: {
    payload: { ruleID: string; filePaths: string[]; relativePath: string };
    result: AppSnapshot;
  };
  trashPhotos: {
    payload: { filePaths: string[] };
    result: AppSnapshot;
  };
  /** Writes nothing: what each merge would do, in the order of `groups`. */
  planDuplicateMerges: {
    payload: { groups: CopiesToMergeDTO[] };
    result: MergePlanDTO[];
  };
  mergeDuplicates: {
    payload: { groups: CopiesToMergeDTO[] };
    result: AppSnapshot;
  };
  undoRename: {
    payload?: { recordID?: string | null };
    result: AppSnapshot;
  };
  undoLatestAction: { payload?: Record<string, never>; result: ReplayedActionDTO };
  redoLatestAction: { payload?: Record<string, never>; result: ReplayedActionDTO };
  /** The towns that Verso knows, then the places of OpenStreetMap. */
  searchPlaces: {
    payload: { query: string; language: UILanguage };
    result: PlaceSuggestionDTO[];
  };
  detectFaces: {
    payload: { filePath: string };
    result: FaceRegionDTO[];
  };
  searchContacts: {
    payload: { query: string };
    result: string[];
  };
  approveFaceSuggestions: {
    payload: {
      approvals: Array<{ filePath: string; faceRegion: FaceRegionDTO }>;
      undoGroupID?: string;
    };
    result: ApplyMetadataBatchResultDTO;
  };
  analyzeFolderPeople: {
    payload: { ruleID: string; relativeSubfolderPath?: string | null; forceIndex?: boolean };
    result: PeopleAnalysisDTO;
  };
  /** `completesLast`: part of the action just before, one undo takes both back. */
  dismissAISuggestions: {
    payload: { keys: string[]; completesLast?: boolean };
    result: { dismissedCount: number };
  };
  /** Everything that was refused can be proposed again. */
  restoreSuggestions: { payload?: Record<string, never>; result: AppSnapshot };
  getAIIndexStats: {
    payload?: Record<string, never>;
    result: VersoIndexStatsDTO;
  };
  clearAIIndex: {
    payload?: Record<string, never>;
    result: VersoIndexStatsDTO;
  };
  findVisuallySimilarPhotos: {
    payload: {
      ruleID: string;
      anchorFilePath: string;
      relativeSubfolderPath?: string | null;
      maxResults?: number;
      minSimilarityPct?: number;
    };
    result: SimilarPhotosResultDTO;
  };
  estimatePhotoDate: { payload: { filePath: string }; result: DateEstimateDTO | null };
  answerEvent: {
    payload: { filePaths: string[]; isSameEvent: boolean; completesLast?: boolean };
    result: null;
  };
  findEventPlace: { payload: { filePaths: string[] }; result: EventPlaceDTO | null };
  /** One answer for each group. */
  findSharedDetails: { payload: { groups: string[][] }; result: SharedDetailsDTO[] };
  /** One answer for each text, and `null` for one that is no date. */
  readDates: { payload: { texts: string[] }; result: Array<TypedDateDTO | null> };
  readUnclearDate: { payload: { text: string }; result: TypedDateDTO[] };
  getDrafts: { payload?: Record<string, never>; result: TypedDraftDTO[] };
  saveDraft: { payload: TypedDraftDTO; result: null };
  findKnownPlaces: { payload: { text: string }; result: PlaceSuggestionDTO[] };
  suggestPhotoDetails: {
    payload: { ruleID: string; relativeSubfolderPath: string | null; filePaths: string[] };
    result: PhotoSuggestionsDTO;
  };
  setPrintedDatesChoice: {
    payload: { folderPath: string; trust: PrintedDatesTrust | null; order: DayOrder | null };
    result: AppSnapshot;
  };
  createAlbum: {
    payload: {
      name: string;
      filePaths?: string[];
      search?: AlbumSearchDTO;
      completesLast?: boolean;
    };
    result: AppSnapshot;
  };
  changeAlbumSearch: {
    payload: { albumID: string; search: AlbumSearchDTO };
    result: AppSnapshot;
  };
  renameAlbum: { payload: { albumID: string; name: string }; result: AppSnapshot };
  removeAlbum: { payload: { albumID: string }; result: AppSnapshot };
  addPhotosToAlbum: { payload: { albumID: string; filePaths: string[] }; result: AppSnapshot };
  removePhotosFromAlbum: { payload: { albumID: string; filePaths: string[] }; result: AppSnapshot };
  setBirthYear: { payload: { name: string; year: number | null }; result: AppSnapshot };
  setBirthYears: {
    payload: { people: Array<{ name: string; year: number }> };
    result: AppSnapshot;
  };
  findBirthYears: {
    payload: {
      ruleID?: string;
      relativeSubfolderPath?: string | null;
      names?: string[];
    };
    result: BirthYearsDTO;
  };
  getKnownPerson: { payload: { name: string }; result: KnownPersonDTO };
  /** Under which name someone is in the contacts. */
  linkContact: { payload: { name: string; contact: string }; result: AppSnapshot };
  /** Everyone who is named in the watched folders. */
  getKnownPeople: { payload?: Record<string, never>; result: string[] };
  setDeathYear: { payload: { name: string; year: number | null }; result: AppSnapshot };
  rotateMediaLossless: {
    payload: { filePaths: string[]; degreesClockwise: number; undoGroupID?: string };
    result: ApplyMetadataBatchResultDTO;
  };
  getPhotoVoice: { payload: { filePath: string; withSound?: boolean }; result: PhotoVoiceDTO };
  /** Listens, and tells whether the voice will stay beside the photo. */
  startStory: { payload: { filePath: string | null; names: string[] }; result: boolean };
  finishStory: { payload: Record<string, never>; result: ToldStoryDTO };
  readStory: {
    payload: {
      text: string;
      knownPeople: string[];
      photo: { people: string[]; caption: string };
    };
    result: SpokenStoryDTO;
  };
  getDescriberStatus: { payload: Record<string, never>; result: DescriberStatusDTO };
  downloadDescriber: { payload: Record<string, never>; result: DescriberStatusDTO };
  stopDescriberDownload: { payload: Record<string, never>; result: DescriberStatusDTO };
  removeDescriber: { payload: Record<string, never>; result: DescriberStatusDTO };
  /** The details that were typed and not saved yet help, and so do the ones of the photo. */
  describePhoto: {
    payload: { filePath: string; people: string[]; place: string; caption: string };
    result: PhotoDescriptionDTO;
  };
  stopDescribing: { payload: Record<string, never>; result: null };
  removePhotoVoice: { payload: { filePath: string }; result: AppSnapshot };
  exportPhotosNormalized: {
    payload: PhotoExportPayloadDTO;
    result: PhotoExportResultDTO;
  };
  getAIIndexProgress: {
    payload?: Record<string, never>;
    result: AIIndexProgressDTO;
  };
  setAIIndexPaused: {
    payload: { paused: boolean };
    result: AIIndexProgressDTO;
  };
  splitFlatbedScan: {
    payload: { filePath: string };
    result: SplitFlatbedScanResultDTO;
  };
  previewPhotoRestoration: {
    payload: { filePath: string; strength?: number };
    result: PhotoRestorationPreviewDTO;
  };
  saveRestoredPhotoCopy: {
    payload: { filePath: string; strength?: number };
    result: SaveRestoredCopyResultDTO;
  };
  saveCroppedCopy: {
    /** `degrees` is clockwise. The area belongs to the turned photo, from 0 to 1. */
    payload: { filePath: string; degrees: number; area: CropAreaDTO };
    result: { outputPath: string };
  };
  frameCrop: {
    payload: CropFrameRequestDTO;
    result: CropFrameDTO;
  };
  exportSouvenirBookPdf: {
    payload: SouvenirBookPayloadDTO;
    result: SouvenirBookResultDTO;
  };
  getMasterFilesLocked: {
    payload?: Record<string, never>;
    result: MasterFilesLockStateDTO;
  };
  setMasterFilesLocked: {
    payload: { locked: boolean };
    result: MasterFilesLockStateDTO;
  };
  exportArchivalInventory: {
    payload?: ArchivalInventoryPayloadDTO;
    result: ArchivalInventoryResultDTO;
  };
  getBackupStatus: {
    payload?: Record<string, never>;
    result: BackupStatusDTO;
  };
  chooseBackupFolder: {
    payload?: { folderPath?: string };
    result: BackupStatusDTO;
  };
  startBackup: {
    payload: { checkEverything: boolean };
    result: BackupStatusDTO;
  };
  stopBackup: {
    payload?: Record<string, never>;
    result: BackupStatusDTO;
  };
  findLostPhotos: {
    payload?: Record<string, never>;
    result: LostPhotosDTO;
  };
  restorePhotos: {
    payload: { moments: string[] };
    result: BackupStatusDTO;
  };
  restoreSettings: {
    payload?: Record<string, never>;
    result: BackupStatusDTO;
  };
  restoreEverything: {
    payload?: { folderPath?: string };
    result: BackupStatusDTO;
  };
  getContactList: {
    payload?: Record<string, never>;
    result: ContactListDTO;
  };
  importContacts: {
    payload?: { filePath?: string };
    result: ContactListDTO;
  };
  clearContacts: {
    payload?: Record<string, never>;
    result: ContactListDTO;
  };
  createQuestionnaire: {
    payload: QuestionnairePayloadDTO;
    result: QuestionnaireResultDTO;
  };
  getQuestionnaires: {
    payload?: Record<string, never>;
    result: QuestionnaireSummaryDTO[];
  };
  readQuestionnaire: {
    payload: AnswerSourceDTO;
    /** Nothing when the person chose no file. */
    result: AnsweredQuestionnaireDTO | null;
  };
  reviewAnswers: {
    payload: {
      photos: Array<Pick<AnsweredPhotoDTO, "photo" | "faces" | "draft">>;
    };
    /** In the same order. */
    result: AnswerEffectDTO[];
  };
  /** The faces that a person placed, then the detected ones that are somewhere else. */
  mergeFaces: {
    payload: { faces: FaceRegionDTO[]; detected: FaceRegionDTO[] };
    result: FaceRegionDTO[];
  };
  /** The pages that the person asks for or, without `page`, those that they have not seen yet. */
  getIntroduction: {
    payload: { page?: IntroductionKind };
    result: IntroductionDTO | null;
  };
  introductionSeen: {
    payload: Record<string, never>;
    result: AppSnapshot;
  };
  /** What GitHub answers about the latest release. `null` when the version that runs is the latest. */
  readRelease: {
    payload: { current: string; release: unknown };
    result: {
      version: string;
      url: string;
      update: { url: string; size: number; sha256: string } | null;
    } | null;
  };
  setBackupOptions: {
    payload: BackupOptionsDTO;
    result: BackupStatusDTO;
  };
};

export type BridgeCommandName = keyof BridgeCommandMap;

/** Commands that answer with the whole application state. */
export type SnapshotCommand = {
  [K in BridgeCommandName]: BridgeCommandMap[K]["result"] extends AppSnapshot ? K : never;
}[BridgeCommandName];

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
    __VERSO_PUSH_SNAPSHOT__?: (snapshot: AppSnapshot) => void;
    __VERSO_PUSH_MEDIA_BATCH__?: (event: MediaMetadataBatchEventDTO) => void;
    __VERSO_AI_PROGRESS__?: (event: AIIndexProgressDTO) => void;
    __VERSO_STORY_PROGRESS__?: (event: StoryProgressDTO) => void;
  }
}

type SnapshotListener = (snapshot: AppSnapshot) => void;
type MediaBatchListener = (event: MediaMetadataBatchEventDTO) => void;
type AIIndexProgressListener = (event: AIIndexProgressDTO) => void;
type StoryProgressListener = (event: StoryProgressDTO) => void;

/** Reaches the app around this page. Without it there is no answer, and never an invented one. */
async function askHost(command: BridgeCommandName, payload: unknown): Promise<unknown> {
  const host = window.__TAURI_INTERNALS__;
  if (!host) throw new Error("This page only works inside the Verso app");
  return host.invoke("verso_ipc", { command, payload });
}

/** They can be undone, and answer without the state of the app. */
const UNDOABLE_ACTIONS: ReadonlySet<BridgeCommandName> = new Set([
  "applyMetadataBatch",
  "undoMetadataBatch",
  "approveFaceSuggestions",
  "rotateMediaLossless",
  "undoLatestAction",
  "redoLatestAction",
  "dismissAISuggestions",
  "answerEvent",
]);

export class VersoBridgeClient {
  private readonly listeners = new Set<SnapshotListener>();
  private readonly mediaBatchListeners = new Set<MediaBatchListener>();
  private readonly aiProgressListeners = new Set<AIIndexProgressListener>();
  private readonly storyProgressListeners = new Set<StoryProgressListener>();

  constructor() {
    if (typeof window !== "undefined") {
      window.__VERSO_PUSH_SNAPSHOT__ = (snapshot: AppSnapshot) => {
        for (const listener of this.listeners) {
          listener(snapshot);
        }
      };
      window.__VERSO_PUSH_MEDIA_BATCH__ = (event: MediaMetadataBatchEventDTO) => {
        for (const listener of this.mediaBatchListeners) {
          listener(event);
        }
      };
      window.__VERSO_AI_PROGRESS__ = (event: AIIndexProgressDTO) => {
        for (const listener of this.aiProgressListeners) {
          listener(event);
        }
      };
      window.__VERSO_STORY_PROGRESS__ = (event: StoryProgressDTO) => {
        for (const listener of this.storyProgressListeners) {
          listener(event);
        }
      };
    }
  }

  async invoke<K extends BridgeCommandName>(
    command: K,
    payload?: BridgeCommandMap[K]["payload"],
  ): Promise<BridgeCommandMap[K]["result"]> {
    const result = (await askHost(command, payload ?? {})) as BridgeCommandMap[K]["result"];
    if (UNDOABLE_ACTIONS.has(command)) void this.showNextSteps();
    return result;
  }

  /** These answers only describe photos: the Undo button reads what it can do now. */
  private async showNextSteps(): Promise<void> {
    if (this.listeners.size === 0) return;
    try {
      const snapshot = await this.invoke("getSnapshot");
      this.listeners.forEach((listener) => listener(snapshot));
    } catch {
      // The edit worked. The button follows at the next change.
    }
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onMediaBatch(listener: MediaBatchListener): () => void {
    this.mediaBatchListeners.add(listener);
    return () => {
      this.mediaBatchListeners.delete(listener);
    };
  }

  onStoryProgress(listener: StoryProgressListener): () => void {
    this.storyProgressListeners.add(listener);
    return () => {
      this.storyProgressListeners.delete(listener);
    };
  }

  onAIIndexProgress(listener: AIIndexProgressListener): () => void {
    this.aiProgressListeners.add(listener);
    return () => {
      this.aiProgressListeners.delete(listener);
    };
  }
}

export const versoBridge = new VersoBridgeClient();
