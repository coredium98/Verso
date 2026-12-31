import type {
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
  PreferencesDTO,
  SharedPlaceDTO,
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
  searchPlaces: {
    payload: { query: string; language: "fr" | "en" };
    result: Array<{
      id: string;
      label: string;
      city: string;
      state: string;
      country: string;
      sublocation?: string;
      latitude: number;
      longitude: number;
      source: "local" | "openstreetmap";
    }>;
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
  findSharedPlaces: {
    payload: { groups: string[][] };
    result: Array<SharedPlaceDTO | null>;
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

export interface BridgeTransport {
  invoke<K extends BridgeCommandName>(
    command: K,
    payload?: BridgeCommandMap[K]["payload"],
  ): Promise<BridgeCommandMap[K]["result"]>;
}

class NativeOrPreviewTransport implements BridgeTransport {
  private previewState: AppSnapshot = {
    version: "0.1.0",
    isGloballyPaused: false,
    launchAtLoginEnabled: false,
    showMenuBarExtra: true,
    uiLanguage: "fr",
    preferences: {
      appearance: "system",
      textScale: "normal",
      highContrast: false,
      checksForUpdates: true,
    },
    rules: [
      {
        id: "demo-rule-1",
        folderPath: "/Volumes/Archive/Collections",
        folderName: "Collections",
        isEnabled: true,
        targetMode: "subfolders",
        customPrefix: "",
        effectiveDirectPrefix: "Collections",
        separator: "-",
        zeroPadDigits: 1,
        counterScope: "perPrefix",
        mediaFilter: "photosAndVideos",
        lowercaseExtension: false,
        includeNestedSubfolders: true,
        knownPrefixes: [],
        directNextSequencePreview: "Collections-1",
        discoveredSubfolders: [
          {
            relativePath: "ABC",
            folderName: "ABC",
            effectivePrefix: "ABC",
            customPrefix: "",
            isPaused: false,
            counterScopeOverride: null,
            knownPrefixes: ["ABC"],
            mediaFileCount: 4,
            nextSequencePreview: "ABC-5",
          },
          {
            relativePath: "ABC/Prints",
            folderName: "Prints",
            effectivePrefix: "CDE",
            customPrefix: "CDE",
            isPaused: false,
            counterScopeOverride: "perPrefix",
            knownPrefixes: ["XYZ", "CDE"],
            mediaFileCount: 5,
            nextSequencePreview: "CDE-3",
          },
        ],
      },
    ],
    albums: [],
    birthYears: {},
    deathYears: {},
    undoableCount: 1,
    recentActivity: [
      {
        id: "act-1",
        ruleID: "demo-rule-1",
        directoryPath: "/Volumes/Archive/Collections/ABC/Prints",
        originalFilename: "SCAN_0042.tif",
        newFilename: "CDE-2.tif",
        appliedPrefix: "CDE",
        sequenceNumber: 2,
        timestamp: "2026-12-15T19:00:00Z",
        destinationPath: "/Volumes/Archive/Collections/ABC/Prints/CDE-2.tif",
      },
    ],
  };

  async invoke<K extends BridgeCommandName>(
    command: K,
    payload?: BridgeCommandMap[K]["payload"],
  ): Promise<BridgeCommandMap[K]["result"]> {
    const webkitHandler =
      typeof window !== "undefined" ? window.webkit?.messageHandlers?.verso : undefined;
    if (webkitHandler) {
      const raw = await webkitHandler.postMessage({
        command,
        payload: payload ?? {},
      });
      if (typeof raw === "string") {
        const parsed = JSON.parse(raw) as { ok: boolean; data?: unknown; error?: string };
        if (!parsed.ok) {
          throw new Error(parsed.error ?? `Bridge command ${command} failed`);
        }
        return parsed.data as BridgeCommandMap[K]["result"];
      }
      const envelope = raw as { ok: boolean; data?: unknown; error?: string };
      if (!envelope.ok) {
        throw new Error(envelope.error ?? `Bridge command ${command} failed`);
      }
      return envelope.data as BridgeCommandMap[K]["result"];
    }

    const tauriInternals = typeof window !== "undefined" ? window.__TAURI_INTERNALS__ : undefined;
    if (tauriInternals) {
      return (await tauriInternals.invoke("verso_ipc", {
        command,
        payload: (payload ?? {}) as Record<string, unknown>,
      })) as BridgeCommandMap[K]["result"];
    }

    return this.handlePreviewCommand(command, payload);
  }

  private handlePreviewCommand<K extends BridgeCommandName>(
    command: K,
    payload?: BridgeCommandMap[K]["payload"],
  ): BridgeCommandMap[K]["result"] {
    switch (command) {
      case "getSnapshot":
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
      case "setGlobalPause": {
        const p = payload as BridgeCommandMap["setGlobalPause"]["payload"];
        this.previewState = { ...this.previewState, isGloballyPaused: p.paused };
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
      }
      case "setShowMenuBarExtra": {
        const p = payload as BridgeCommandMap["setShowMenuBarExtra"]["payload"];
        this.previewState = { ...this.previewState, showMenuBarExtra: p.visible };
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
      }
      case "setLanguage": {
        const p = payload as BridgeCommandMap["setLanguage"]["payload"];
        this.previewState = { ...this.previewState, uiLanguage: p.language };
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
      }
      case "setPreferences": {
        const p = payload as BridgeCommandMap["setPreferences"]["payload"];
        const preferences = { ...this.previewState.preferences, ...p };
        this.previewState = { ...this.previewState, preferences };
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
      }
      case "inspectMedia":
        return {
          filePath: "/Volumes/Archive/Collections/ABC/Prints/CDE-2.tif",
          filename: "CDE-2.tif",
          mediaKind: "photo",
          fileSizeBytes: 18_420_000,
          pixelWidth: 4200,
          pixelHeight: 2800,
          captureDateRaw: "2026:05:18 14:10:00",
          cameraMake: "Generic",
          cameraModel: "Digital Back",
          gps: null,
        } as BridgeCommandMap[K]["result"];
      case "quickLookMedia":
      case "revealInFinder":
      case "openPhotosWith":
      case "copyToClipboard":
      case "updateWindow":
      case "openPrivacySettings":
        return { ok: true } as BridgeCommandMap[K]["result"];
      case "clearActivity":
        this.previewState = { ...this.previewState, recentActivity: [] };
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
      case "undoRename": {
        const p = payload as BridgeCommandMap["undoRename"]["payload"];
        const targetID = p?.recordID ?? this.previewState.recentActivity[0]?.id;
        this.previewState = {
          ...this.previewState,
          recentActivity: this.previewState.recentActivity.filter((r) => r.id !== targetID),
        };
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
      }
      case "undoLatestAction": {
        const hasRename = this.previewState.recentActivity.length > 0;
        return {
          kind: hasRename ? "rename" : "none",
          snapshot: hasRename ? this.handlePreviewCommand("undoLatestBatch") : null,
        } as BridgeCommandMap[K]["result"];
      }
      case "undoLatestBatch": {
        const first = this.previewState.recentActivity[0];
        if (!first) return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
        this.previewState = {
          ...this.previewState,
          recentActivity: first.batchID
            ? this.previewState.recentActivity.filter((r) => r.batchID !== first.batchID)
            : this.previewState.recentActivity.slice(1),
        };
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
      }
      case "dismissError":
        this.previewState = { ...this.previewState, lastError: null };
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
      case "listPhotoApps":
      case "searchContacts":
        return [] as BridgeCommandMap[K]["result"];
      case "createContact": {
        const p = payload as BridgeCommandMap["createContact"]["payload"];
        const full = `${p?.givenName ?? ""} ${p?.familyName ?? ""}`.trim();
        return {
          created: true,
          alreadyExists: false,
          displayName: full || p?.nickname || "",
          contactIdentifier: "preview-contact-id",
          error: null,
        } as BridgeCommandMap[K]["result"];
      }
      case "previewWhitespaceCleanup":
        return {
          totalFiles: 0,
          affectedDirectories: 0,
          categories: [],
          samples: [],
        } as BridgeCommandMap[K]["result"];
      case "previewSeriesAction":
        return {
          totalFiles: 0,
          samples: [],
        } as BridgeCommandMap[K]["result"];
      case "previewCapitalizeFolders":
        return {
          totalFolders: 0,
          totalFiles: 0,
          folderSamples: [],
          fileSamples: [],
        } as BridgeCommandMap[K]["result"];
      case "previewNumberExisting":
        return {
          totalFiles: 0,
          affectedDirectories: 0,
          samples: [],
        } as BridgeCommandMap[K]["result"];
      case "previewRootInbox":
      case "addIgnoredRootPrefix":
      case "removeIgnoredRootPrefix":
        return {
          totalFiles: 0,
          groups: [],
          availableSubfolders: [],
          suggestedNoisePrefix: null,
          ignoredRootPrefixes: [],
        } as BridgeCommandMap[K]["result"];
      case "listFolderMedia":
        return [] as BridgeCommandMap[K]["result"];
      case "applyMetadataBatch":
      case "undoMetadataBatch":
        return {
          updatedCount: 0,
          failedCount: 0,
          firstError: null,
          canUndoMetadata: false,
        } as BridgeCommandMap[K]["result"];
      case "analyzeFolderPeople":
        return {
          engineName: "arcface-r100-ane",
          isBiometricModelLoaded: true,
          indexedPhotoCount: 0,
          totalLocalPhotoCount: 0,
          knownSuggestions: [],
          unknownClusters: [],
        } as BridgeCommandMap[K]["result"];
      case "dismissAISuggestions":
        return { dismissedCount: 0 } as BridgeCommandMap[K]["result"];
      case "getAIIndexStats":
      case "clearAIIndex":
        return {
          indexedPhotoCount: 0,
          indexedFaceCount: 0,
          dismissedSuggestionCount: 0,
          databaseSizeBytes: 0,
          activeFaceModel: "arcface-r100-ane",
        } as BridgeCommandMap[K]["result"];
      case "analyzeFolderScans":
        return {
          insights: {},
          duplicateGroups: [],
          dismissedKeys: [],
        } as BridgeCommandMap[K]["result"];
      case "findVisuallySimilarPhotos": {
        const p = payload as BridgeCommandMap["findVisuallySimilarPhotos"]["payload"];
        return {
          anchorFilePath: p?.anchorFilePath ?? "",
          matches: [],
        } as BridgeCommandMap[K]["result"];
      }
      case "findEvents":
        return { groups: [], unclearFolders: [], keyPhotos: [] } as BridgeCommandMap[K]["result"];
      case "findBirthYears":
        return {
          people: [],
          unknown: [],
          canAsk: false,
        } as unknown as BridgeCommandMap[K]["result"];
      case "findPrintedDates":
        return [] as unknown as BridgeCommandMap[K]["result"];
      case "findSharedPlaces":
        return [] as unknown as BridgeCommandMap[K]["result"];
      case "answerEvent":
      case "findEventPlace":
      case "estimatePhotoDate":
        return null as BridgeCommandMap[K]["result"];
      case "rotateMediaLossless":
        return {
          updatedCount: 0,
          failedCount: 0,
          firstError: null,
          canUndoMetadata: false,
          updatedItems: [],
        } as BridgeCommandMap[K]["result"];
      case "startVoiceDictation":
        return {
          started: false,
          keepsVoice: false,
          error: "Preview mode",
        } as BridgeCommandMap[K]["result"];
      case "stopVoiceDictation":
        return {
          transcript: "",
          isVoiceKept: false,
        } as BridgeCommandMap[K]["result"];
      case "getPhotoVoice":
        return { path: null, sound: null } as BridgeCommandMap[K]["result"];
      case "exportPhotosNormalized":
        return {
          exportedCount: 0,
          failedCount: 0,
          destinationDirectory: null,
          firstError: null,
        } as BridgeCommandMap[K]["result"];
      case "getAIIndexProgress":
      case "setAIIndexPaused": {
        const paused =
          command === "setAIIndexPaused"
            ? Boolean((payload as BridgeCommandMap["setAIIndexPaused"]["payload"])?.paused)
            : false;
        return {
          isIndexing: false,
          isPaused: paused,
          processedCount: 0,
          totalCount: 0,
          currentFilename: null,
        } as BridgeCommandMap[K]["result"];
      }
      case "splitFlatbedScan":
        return {
          detectedCount: 0,
          createdFiles: [],
          masterPreserved: true,
          message: "Preview mode",
        } as BridgeCommandMap[K]["result"];
      case "previewPhotoRestoration": {
        const p = payload as BridgeCommandMap["previewPhotoRestoration"]["payload"];
        return {
          filePath: p.filePath,
          beforeDataUrl: "",
          afterDataUrl: "",
          detectedCast: "neutral",
        } as BridgeCommandMap[K]["result"];
      }
      case "saveRestoredPhotoCopy":
        return {
          outputPath: "",
          masterPreserved: true,
          updatedItem: null,
        } as BridgeCommandMap[K]["result"];
      case "saveCroppedCopy":
        return { outputPath: "" } as BridgeCommandMap[K]["result"];
      case "exportSouvenirBookPdf":
        return {
          outputPath: null,
          pageCount: 0,
          photoCount: 0,
          cancelled: true,
        } as BridgeCommandMap[K]["result"];
      case "getMasterFilesLocked":
        return { masterFilesLocked: false } as BridgeCommandMap[K]["result"];
      case "setMasterFilesLocked": {
        const locked = Boolean((payload as { locked?: boolean } | undefined)?.locked);
        return { masterFilesLocked: locked } as BridgeCommandMap[K]["result"];
      }
      case "exportArchivalInventory":
        return {
          csvPath: null,
          jsonPath: null,
          photoCount: 0,
          cancelled: true,
        } as BridgeCommandMap[K]["result"];
      case "createQuestionnaire":
        return { files: [], photoCount: 0, skippedCount: 0 } as BridgeCommandMap[K]["result"];
      case "getQuestionnaires":
        return [] as BridgeCommandMap[K]["result"];
      case "readQuestionnaire":
        return null as BridgeCommandMap[K]["result"];
      case "getContactList":
      case "importContacts":
      case "clearContacts":
        return { count: 0, birthYearCount: 0, addedCount: null } as BridgeCommandMap[K]["result"];
      case "findLostPhotos":
        return { moments: [], earlierFolder: null } as BridgeCommandMap[K]["result"];
      case "getBackupStatus":
      case "chooseBackupFolder":
      case "restorePhotos":
      case "restoreSettings":
      case "restoreEverything":
      case "startBackup":
      case "stopBackup":
      case "setBackupOptions":
        return {
          folder: null,
          isConnected: false,
          isAutomatic: true,
          includesCloud: false,
          progress: null,
          completedAt: null,
          safeCount: 0,
          notices: [],
          hasCopies: false,
          restored: null,
        } as BridgeCommandMap[K]["result"];
      default:
        return structuredClone(this.previewState) as BridgeCommandMap[K]["result"];
    }
  }
}

export class VersoBridgeClient {
  private readonly listeners = new Set<SnapshotListener>();
  private readonly mediaBatchListeners = new Set<MediaBatchListener>();
  private readonly menuListeners = new Set<MenuActionListener>();
  private readonly activeListeners = new Set<WindowActiveListener>();
  private readonly dragListeners = new Set<DragHoverListener>();
  private readonly voiceListeners = new Set<VoiceTranscriptListener>();
  private readonly aiProgressListeners = new Set<AIIndexProgressListener>();
  private readonly transport: BridgeTransport;

  constructor(transport: BridgeTransport = new NativeOrPreviewTransport()) {
    this.transport = transport;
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
    return this.transport.invoke(command, payload);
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
