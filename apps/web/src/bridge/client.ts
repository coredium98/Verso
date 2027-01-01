import type {
  TypedDraftDTO,
  TypedDateDTO,
  SpokenStoryDTO,
  SharedDetailsDTO,
  PlaceSuggestionDTO,
  PhotoSuggestionsDTO,
  FolderSuggestionsDTO,
  DateProblemDTO,
  AlbumSearchDTO,
  ApplePhotosResultDTO,
  AIIndexProgressDTO,
  AppSnapshot,
  ApplyInboxRoutingPayload,
  ApplyMetadataBatchResultDTO,
  ArchivalInventoryPayloadDTO,
  ArchivalInventoryResultDTO,
  BackupOptionsDTO,
  BackupStatusDTO,
  AnswerSourceDTO,
  AnsweredQuestionnaireDTO,
  BirthYearsDTO,
  ContactListDTO,
  QuestionnairePayloadDTO,
  QuestionnaireResultDTO,
  QuestionnaireSummaryDTO,
  CapitalizationPreviewDTO,
  CreateContactPayloadDTO,
  CreateContactResultDTO,
  FaceRegionDTO,
  DateEstimateDTO,
  DayOrder,
  EventPlaceDTO,
  EventsDTO,
  PrintedDatesFolderDTO,
  PrintedDatesTrust,
  FolderScanAnalysisDTO,
  LostPhotosDTO,
  MasterFilesLockStateDTO,
  MediaMetadataBatchEventDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  NativeMenuActionEvent,
  NumberExistingPreviewDTO,
  PeopleAnalysisDTO,
  PhotoAppDTO,
  PhotoExportPayloadDTO,
  PhotoExportResultDTO,
  PhotoRestorationPreviewDTO,
  RootInboxPreviewDTO,
  SaveRestoredCopyResultDTO,
  SeriesActionPayload,
  SeriesActionPreviewDTO,
  SetSubfolderOverridePayload,
  SimilarPhotosResultDTO,
  SouvenirBookPayloadDTO,
  SouvenirBookResultDTO,
  SplitFlatbedScanResultDTO,
  UILanguage,
  UndoLatestActionResultDTO,
  UpdateRulePayload,
  VersoIndexStatsDTO,
  PhotoVoiceDTO,
  VoiceDictationStartResultDTO,
  VoiceDictationStopResultDTO,
  VoiceTranscriptEventDTO,
  WhitespaceCleanupPreviewDTO,
  WhitespaceIssueKind,
  WindowStateDTO,
  PhotoViewDTO,
  PhotoViewPayload,
  PreferencesDTO,
} from "../types/domain";
import type { CropFrame } from "../utils/cropFrame";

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
  updateWindow: { payload: WindowStateDTO; result: { ok: boolean } };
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
  /** Without `appID`, the person chooses the app in a window of the system. */
  openPhotosWith: { payload: { filePaths: string[]; appID?: string }; result: { ok: boolean } };
  copyToClipboard: { payload: { text: string }; result: { ok: boolean } };
  clearActivity: { payload?: Record<string, never>; result: AppSnapshot };
  dismissError: { payload?: Record<string, never>; result: AppSnapshot };
  reauthorizeFolder: { payload: { ruleID: string }; result: AppSnapshot };
  openPrivacySettings: { payload?: Record<string, never>; result: { ok: boolean } };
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
    payload: { ruleID: string; relativeSubfolderPath?: string | null };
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
  undoRename: {
    payload?: { recordID?: string | null };
    result: AppSnapshot;
  };
  undoLatestBatch: {
    payload?: Record<string, never>;
    result: AppSnapshot;
  };
  undoLatestAction: {
    payload?: Record<string, never>;
    result: UndoLatestActionResultDTO;
  };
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
  createContact: {
    payload: CreateContactPayloadDTO;
    result: CreateContactResultDTO;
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
  dismissAISuggestions: {
    payload: { keys: string[] };
    result: { dismissedCount: number };
  };
  getAIIndexStats: {
    payload?: Record<string, never>;
    result: VersoIndexStatsDTO;
  };
  clearAIIndex: {
    payload?: Record<string, never>;
    result: VersoIndexStatsDTO;
  };
  analyzeFolderScans: {
    payload: { ruleID: string; relativeSubfolderPath?: string | null; forceIndex?: boolean };
    result: FolderScanAnalysisDTO;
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
  findEvents: {
    payload: { ruleID: string; relativeSubfolderPath?: string | null };
    result: EventsDTO;
  };
  answerEvent: { payload: { filePaths: string[]; isSameEvent: boolean }; result: null };
  findEventPlace: { payload: { filePaths: string[] }; result: EventPlaceDTO | null };
  /** One answer for each group. */
  findSharedDetails: { payload: { groups: string[][] }; result: SharedDetailsDTO[] };
  /** One answer for each text, and `null` for one that is no date. */
  readDates: { payload: { texts: string[] }; result: Array<TypedDateDTO | null> };
  getDrafts: { payload?: Record<string, never>; result: TypedDraftDTO[] };
  saveDraft: { payload: TypedDraftDTO; result: null };
  readStory: { payload: { text: string; knownPeople: string[] }; result: SpokenStoryDTO };
  findKnownPlaces: { payload: { text: string }; result: PlaceSuggestionDTO[] };
  suggestPhotoDetails: {
    payload: { ruleID: string; relativeSubfolderPath: string | null; filePaths: string[] };
    result: PhotoSuggestionsDTO;
  };
  suggestFolderDetails: {
    payload: {
      ruleID: string;
      relativeSubfolderPath: string | null;
      /** The photos that already receive the place of their event. */
      placedWithEvent: string[];
    };
    result: FolderSuggestionsDTO;
  };
  findDateProblems: {
    payload: { ruleID: string; relativeSubfolderPath: string | null };
    result: Array<DateProblemDTO & { filePath: string }>;
  };
  findPrintedDates: {
    payload: { ruleID: string; relativeSubfolderPath?: string | null };
    result: PrintedDatesFolderDTO[];
  };
  setPrintedDatesChoice: {
    payload: { folderPath: string; trust: PrintedDatesTrust | null; order: DayOrder | null };
    result: AppSnapshot;
  };
  createAlbum: {
    payload: { name: string; filePaths?: string[]; search?: AlbumSearchDTO };
    result: AppSnapshot;
  };
  renameAlbum: { payload: { albumID: string; name: string }; result: AppSnapshot };
  removeAlbum: { payload: { albumID: string }; result: AppSnapshot };
  addPhotosToAlbum: { payload: { albumID: string; filePaths: string[] }; result: AppSnapshot };
  removePhotosFromAlbum: { payload: { albumID: string; filePaths: string[] }; result: AppSnapshot };
  sendToApplePhotos: {
    payload: { filePaths: string[]; album: string | null };
    result: ApplePhotosResultDTO;
  };
  setBirthYear: { payload: { name: string; year: number | null }; result: AppSnapshot };
  setBirthYears: {
    payload: { people: Array<{ name: string; year: number }> };
    result: AppSnapshot;
  };
  findBirthYears: {
    /** `ask` lets macOS ask for its contacts. */
    payload: {
      ruleID?: string;
      relativeSubfolderPath?: string | null;
      names?: string[];
      ask?: boolean;
    };
    result: BirthYearsDTO;
  };
  setDeathYear: { payload: { name: string; year: number | null }; result: AppSnapshot };
  rotateMediaLossless: {
    payload: { filePaths: string[]; degreesClockwise: number; undoGroupID?: string };
    result: ApplyMetadataBatchResultDTO;
  };
  startVoiceDictation: {
    payload: { language: UILanguage; filePath: string | null };
    result: VoiceDictationStartResultDTO;
  };
  getPhotoVoice: { payload: { filePath: string; withSound?: boolean }; result: PhotoVoiceDTO };
  removePhotoVoice: { payload: { filePath: string }; result: AppSnapshot };
  stopVoiceDictation: {
    payload?: Record<string, never>;
    result: VoiceDictationStopResultDTO;
  };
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
    payload: { filePath: string; degrees: number; area: CropFrame };
    result: { outputPath: string };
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

interface WebKitMessageHandler {
  postMessage(message: unknown): Promise<unknown>;
}

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        verso?: WebKitMessageHandler;
      };
    };
    __TAURI_INTERNALS__?: {
      invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
    __VERSO_PUSH_SNAPSHOT__?: (snapshot: AppSnapshot) => void;
    __VERSO_PUSH_MEDIA_BATCH__?: (event: MediaMetadataBatchEventDTO) => void;
    __VERSO_MENU_ACTION__?: (event: NativeMenuActionEvent) => void;
    __VERSO_WINDOW_ACTIVE__?: (active: boolean) => void;
    __VERSO_DRAG_HOVER__?: (hovering: boolean) => void;
    __VERSO_VOICE_TRANSCRIPT__?: (event: VoiceTranscriptEventDTO) => void;
    __VERSO_AI_PROGRESS__?: (event: AIIndexProgressDTO) => void;
  }
}

type SnapshotListener = (snapshot: AppSnapshot) => void;
type MediaBatchListener = (event: MediaMetadataBatchEventDTO) => void;
type MenuActionListener = (event: NativeMenuActionEvent) => void;
type WindowActiveListener = (active: boolean) => void;
type DragHoverListener = (hovering: boolean) => void;
type VoiceTranscriptListener = (event: VoiceTranscriptEventDTO) => void;
type AIIndexProgressListener = (event: AIIndexProgressDTO) => void;

type HostAnswer = { ok: boolean; data?: unknown; error?: string };

/** Reaches the app around this page. Without it there is no answer, and never an invented one. */
async function askHost(command: BridgeCommandName, payload: unknown): Promise<unknown> {
  const mac = window.webkit?.messageHandlers?.verso;
  if (mac) {
    const raw = await mac.postMessage({ command, payload });
    const answer = (typeof raw === "string" ? JSON.parse(raw) : raw) as HostAnswer;
    if (!answer.ok) throw new Error(answer.error ?? `Bridge command ${command} failed`);
    return answer.data;
  }
  const windows = window.__TAURI_INTERNALS__;
  if (!windows) throw new Error("This page only works inside the Verso app");
  return windows.invoke("verso_ipc", { command, payload });
}

export class VersoBridgeClient {
  private readonly listeners = new Set<SnapshotListener>();
  private readonly mediaBatchListeners = new Set<MediaBatchListener>();
  private readonly menuListeners = new Set<MenuActionListener>();
  private readonly activeListeners = new Set<WindowActiveListener>();
  private readonly dragListeners = new Set<DragHoverListener>();
  private readonly voiceListeners = new Set<VoiceTranscriptListener>();
  private readonly aiProgressListeners = new Set<AIIndexProgressListener>();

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
      window.__VERSO_MENU_ACTION__ = (event: NativeMenuActionEvent) => {
        for (const listener of this.menuListeners) {
          listener(event);
        }
      };
      window.__VERSO_WINDOW_ACTIVE__ = (active: boolean) => {
        for (const listener of this.activeListeners) {
          listener(active);
        }
      };
      window.__VERSO_DRAG_HOVER__ = (hovering: boolean) => {
        for (const listener of this.dragListeners) {
          listener(hovering);
        }
      };
      window.__VERSO_VOICE_TRANSCRIPT__ = (event: VoiceTranscriptEventDTO) => {
        for (const listener of this.voiceListeners) {
          listener(event);
        }
      };
      window.__VERSO_AI_PROGRESS__ = (event: AIIndexProgressDTO) => {
        for (const listener of this.aiProgressListeners) {
          listener(event);
        }
      };
    }
  }

  invoke<K extends BridgeCommandName>(
    command: K,
    payload?: BridgeCommandMap[K]["payload"],
  ): Promise<BridgeCommandMap[K]["result"]> {
    return askHost(command, payload ?? {}) as Promise<BridgeCommandMap[K]["result"]>;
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

  onMenuAction(listener: MenuActionListener): () => void {
    this.menuListeners.add(listener);
    return () => {
      this.menuListeners.delete(listener);
    };
  }

  onWindowActiveChange(listener: WindowActiveListener): () => void {
    this.activeListeners.add(listener);
    return () => {
      this.activeListeners.delete(listener);
    };
  }

  onDragHoverChange(listener: DragHoverListener): () => void {
    this.dragListeners.add(listener);
    return () => {
      this.dragListeners.delete(listener);
    };
  }

  onVoiceTranscript(listener: VoiceTranscriptListener): () => void {
    this.voiceListeners.add(listener);
    return () => {
      this.voiceListeners.delete(listener);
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
