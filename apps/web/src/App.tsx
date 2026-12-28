import { useCallback, useEffect, useRef, useState } from "react";
import { versoBridge, type BridgeCommandMap, type SnapshotCommand } from "./bridge/client";
import { clearMediaScopeCacheForRule, publishUpdatedMediaItems } from "./hooks/useFolderMediaStore";
import { describeEditFailure } from "./utils/photoEdits";
import { ActivityAndInspector } from "./components/ActivityAndInspector";
import { CapitalizeFoldersDialog } from "./components/CapitalizeFoldersDialog";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ContextMenu, type ContextMenuEntry } from "./components/ContextMenu";
import { type FinderViewMode } from "./components/FinderViewSwitcher";
import { InboxTriageDialog } from "./components/InboxTriageDialog";
import { RuleWorkbench, type WorkbenchTab } from "./components/RuleWorkbench";
import { SeriesOrganizerDialog } from "./components/SeriesOrganizerDialog";
import { SettingsModal, type AppearanceMode, type TextScaleMode } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { WhitespaceCleanupDialog } from "./components/WhitespaceCleanupDialog";
import { getCatalog } from "./i18n";
import { joinDisplayPath } from "./utils/platform";
import { checkForVersoUpdate, type UpdateCheckResult } from "./utils/updateChecker";
import { isWindowDragCandidate, shouldZoomWindowOnDoubleClick } from "./utils/windowChrome";
import type {
  AIIndexProgressDTO,
  AppSnapshot,
  CapitalizationPreviewDTO,
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
  InboxRoutingDecisionDTO,
  MediaMetadataDTO,
  NumberExistingPreviewDTO,
  RenameRecordDTO,
  RootInboxPreviewDTO,
  SetSubfolderOverridePayload,
  UILanguage,
  UpdateRulePayload,
  WhitespaceCleanupPreviewDTO,
  WhitespaceIssueKind,
} from "./types/domain";

const STORAGE_KEYS = {
  selectedRuleID: "verso.selectedRuleID",
  sidebarWidth: "verso.sidebarWidth",
  inspectorWidth: "verso.inspectorWidth",
  sidebarCollapsed: "verso.sidebarCollapsed",
  inspectorCollapsed: "verso.inspectorCollapsed",
  appearance: "verso.appearance",
  textScale: "verso.textScale",
  highContrast: "verso.highContrast",
  autoCheckUpdates: "verso.autoCheckUpdates",
  viewMode: "verso.viewMode",
} as const;

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === "undefined") return fallback;
  const raw = Number(window.localStorage.getItem(key));
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  return Math.max(min, Math.min(max, raw));
}

function readStoredBoolean(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  const raw = window.localStorage.getItem(key);
  if (raw === "true") return true;
  if (raw === "false") return false;
  return fallback;
}

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [selectedRuleID, setSelectedRuleID] = useState<string | null>(() =>
    typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEYS.selectedRuleID) : null,
  );
  const [selectedSubfolderPath, setSelectedSubfolderPath] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkbenchTab>("overview");
  const [viewMode, setViewMode] = useState<FinderViewMode>(() => {
    if (typeof window === "undefined") return "icons";
    const stored = window.localStorage.getItem(STORAGE_KEYS.viewMode);
    return stored === "list" || stored === "columns" || stored === "gallery" ? stored : "icons";
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceMode>(() => {
    if (typeof window === "undefined") return "system";
    const stored = window.localStorage.getItem(STORAGE_KEYS.appearance);
    return stored === "light" || stored === "dark" ? stored : "system";
  });
  const [textScale, setTextScale] = useState<TextScaleMode>(() => {
    if (typeof window === "undefined") return "normal";
    return window.localStorage.getItem(STORAGE_KEYS.textScale) === "large" ? "large" : "normal";
  });
  const [highContrast, setHighContrast] = useState(() =>
    readStoredBoolean(STORAGE_KEYS.highContrast, false),
  );
  const [aiProgress, setAiProgress] = useState<AIIndexProgressDTO | null>(null);
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(() =>
    readStoredBoolean(STORAGE_KEYS.autoCheckUpdates, true),
  );
  const [updateState, setUpdateState] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [selectedActivityID, setSelectedActivityID] = useState<string | null>(null);
  const [inspectedMetadata, setInspectedMetadata] = useState<MediaMetadataDTO | null>(null);

  const [sidebarWidth, setSidebarWidth] = useState(() =>
    readStoredNumber(STORAGE_KEYS.sidebarWidth, 248, 188, 340),
  );
  const [inspectorWidth, setInspectorWidth] = useState(() =>
    readStoredNumber(STORAGE_KEYS.inspectorWidth, 300, 240, 440),
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    readStoredBoolean(STORAGE_KEYS.sidebarCollapsed, false),
  );
  const [inspectorCollapsed, setInspectorCollapsed] = useState(() =>
    readStoredBoolean(STORAGE_KEYS.inspectorCollapsed, false),
  );

  const [isWindowActive, setIsWindowActive] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [draggingDivider, setDraggingDivider] = useState<"sidebar" | "inspector" | null>(null);
  const [isDragHovering, setIsDragHovering] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    message: string;
    canUndo?: boolean;
  } | null>(null);
  const [pendingRemoveRule, setPendingRemoveRule] = useState<FolderRuleDTO | null>(null);
  const [pendingTrimPreview, setPendingTrimPreview] = useState<{
    ruleID: string;
    relativeSubfolderPath?: string | null;
    preview: WhitespaceCleanupPreviewDTO;
    fromAutoOffer?: boolean;
  } | null>(null);
  const [pendingCapitalizePreview, setPendingCapitalizePreview] = useState<{
    ruleID: string;
    preview: CapitalizationPreviewDTO;
    fromAutoOffer?: boolean;
  } | null>(null);
  const [pendingNumberExisting, setPendingNumberExisting] = useState<{
    ruleID: string;
    relativeSubfolderPath?: string | null;
    preview: NumberExistingPreviewDTO;
    fromAutoOffer?: boolean;
  } | null>(null);
  const [pendingRootInbox, setPendingRootInbox] = useState<{
    ruleID: string;
    preview: RootInboxPreviewDTO;
  } | null>(null);
  const [newFolderTrigger, setNewFolderTrigger] = useState(0);
  const queuedCapitalizeRuleIDRef = useRef<string | null>(null);
  const queuedNumberRuleIDRef = useRef<string | null>(null);
  const [organizingSeriesTarget, setOrganizingSeriesTarget] = useState<{
    ruleID: string;
    relativePath: string;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuEntry[];
  } | null>(null);

  const draggingPaneRef = useRef<"sidebar" | "inspector" | null>(null);
  const subfolderSearchRef = useRef<HTMLInputElement | null>(null);

  const selectRuleAndPersist = useCallback((id: string | null) => {
    setSelectedRuleID(id);
    setSelectedSubfolderPath(null);
    if (typeof window !== "undefined") {
      if (id) {
        window.localStorage.setItem(STORAGE_KEYS.selectedRuleID, id);
      } else {
        window.localStorage.removeItem(STORAGE_KEYS.selectedRuleID);
      }
    }
  }, []);

  const applySnapshot = useCallback((next: AppSnapshot) => {
    setSnapshot(next);
    setSelectedRuleID((prev) => {
      if (prev && next.rules.some((r) => r.id === prev)) {
        return prev;
      }
      const fallback = next.rules[0]?.id ?? null;
      if (typeof window !== "undefined") {
        if (fallback) {
          window.localStorage.setItem(STORAGE_KEYS.selectedRuleID, fallback);
        } else {
          window.localStorage.removeItem(STORAGE_KEYS.selectedRuleID);
        }
      }
      return fallback;
    });
  }, []);

  useEffect(() => {
    void versoBridge
      .invoke("getSnapshot")
      .then(applySnapshot)
      .catch((err: unknown) => {
        setClientError(err instanceof Error ? err.message : String(err));
      });
    const unsubSnap = versoBridge.subscribe(applySnapshot);
    const unsubActive = versoBridge.onWindowActiveChange(setIsWindowActive);
    const unsubFullscreen = versoBridge.onFullscreenChange((fsState) => {
      setIsFullscreen(fsState);
      document.documentElement.dataset.fullscreen = fsState ? "true" : "false";
    });
    const unsubDrag = versoBridge.onDragHoverChange(setIsDragHovering);
    const unsubAiProgress = versoBridge.onAIIndexProgress((prog) => setAiProgress(prog));
    void versoBridge
      .invoke("getAIIndexProgress")
      .then((prog) => setAiProgress(prog))
      .catch(() => {});

    const handleWindowFocus = () => setIsWindowActive(true);
    const handleWindowBlur = () => setIsWindowActive(false);
    const suppressGenericBrowserMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      e.preventDefault();
    };

    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("contextmenu", suppressGenericBrowserMenu);

    return () => {
      unsubSnap();
      unsubActive();
      unsubFullscreen();
      unsubDrag();
      unsubAiProgress();
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("contextmenu", suppressGenericBrowserMenu);
    };
  }, [applySnapshot]);

  const inspectedActivityRef = useRef<string | null>(null);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem(STORAGE_KEYS.sidebarCollapsed, String(next));
      return next;
    });
  }, []);

  const toggleInspector = useCallback(() => {
    setInspectorCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem(STORAGE_KEYS.inspectorCollapsed, String(next));
      return next;
    });
  }, []);

  const selectedRule =
    snapshot?.rules.find((r) => r.id === selectedRuleID) ?? snapshot?.rules[0] ?? null;

  // Apply explicit Light / Dark / System appearance preference to document root
  useEffect(() => {
    if (appearance === "system") {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = appearance;
    }
    window.localStorage.setItem(STORAGE_KEYS.appearance, appearance);
  }, [appearance]);

  // Apply user-selectable accessibility preferences (Large Text + High Contrast)
  useEffect(() => {
    if (textScale === "large") {
      document.documentElement.dataset.textScale = "large";
    } else {
      delete document.documentElement.dataset.textScale;
    }
    window.localStorage.setItem(STORAGE_KEYS.textScale, textScale);
  }, [textScale]);

  useEffect(() => {
    if (highContrast) {
      document.documentElement.dataset.contrast = "high";
    } else {
      delete document.documentElement.dataset.contrast;
    }
    window.localStorage.setItem(STORAGE_KEYS.highContrast, String(highContrast));
  }, [highContrast]);

  const handleCheckUpdatesNow = useCallback(async () => {
    setCheckingUpdate(true);
    try {
      const result = await checkForVersoUpdate();
      setUpdateState(result);
      if (result.status === "update_available") {
        setUpdateBannerDismissed(false);
      }
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  // Optional non-blocking GitHub Release update check on launch
  useEffect(() => {
    if (!autoCheckUpdates) return;
    void handleCheckUpdatesNow();
  }, [autoCheckUpdates, handleCheckUpdatesNow]);

  // Keep native macOS NSWindow title synced with active content (Apple HIG Toolbars/Windows).
  useEffect(() => {
    const title = selectedRule ? selectedRule.folderName : "";
    void versoBridge.invoke("setWindowTitle", { title });
  }, [selectedRule]);

  const reportError = useCallback((err: unknown) => {
    setClientError(err instanceof Error ? err.message : String(err));
  }, []);

  /** Runs a command that answers with the new state. Shows the error and returns `null` when it fails. */
  const runCommand = useCallback(
    async <K extends SnapshotCommand>(
      command: K,
      payload?: BridgeCommandMap[K]["payload"],
    ): Promise<AppSnapshot | null> => {
      try {
        const next = (await versoBridge.invoke(command, payload)) as AppSnapshot;
        applySnapshot(next);
        return next;
      } catch (err: unknown) {
        setClientError(err instanceof Error ? err.message : String(err));
        return null;
      }
    },
    [applySnapshot],
  );

  const handleCreateSubfolder = useCallback(
    async (ruleID: string, folderName: string) => {
      await runCommand("createSubfolder", { ruleID, folderName });
    },
    [runCommand],
  );

  const handleOpenRootInbox = useCallback(async (ruleID: string) => {
    try {
      const preview = await versoBridge.invoke("previewRootInbox", { ruleID });
      if (preview.totalFiles > 0) {
        setPendingRootInbox({ ruleID, preview });
      }
    } catch (err: unknown) {
      setClientError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleConfirmRootInbox = async (decisions: InboxRoutingDecisionDTO[]) => {
    if (!pendingRootInbox) return;
    const { ruleID } = pendingRootInbox;
    setPendingRootInbox(null);
    await runCommand("applyRootInboxRouting", { ruleID, decisions });
  };

  const handleScanNow = useCallback(
    async (ruleID: string) => {
      const next = await runCommand("scanRuleNow", { ruleID });
      if (!next) return;
      clearMediaScopeCacheForRule(ruleID);
      const scannedRule = next.rules.find((r) => r.id === ruleID);
      if (
        scannedRule &&
        scannedRule.targetMode === "subfolders" &&
        (scannedRule.rootInboxCount ?? 0) > 0
      ) {
        await handleOpenRootInbox(ruleID);
      }
    },
    [handleOpenRootInbox, runCommand],
  );

  const handleReauthorizeFolder = useCallback(
    async (ruleID: string) => {
      await runCommand("reauthorizeFolder", { ruleID });
    },
    [runCommand],
  );

  const handleOpenPrivacySettings = useCallback(async () => {
    await versoBridge.invoke("openPrivacySettings").catch(reportError);
  }, [reportError]);

  const handleRequestTrimSpaces = useCallback(
    async (ruleID: string, relativeSubfolderPath: string | null = null, silentIfEmpty = false) => {
      try {
        const preview = await versoBridge.invoke("previewWhitespaceCleanup", {
          ruleID,
          relativeSubfolderPath,
        });
        if (preview.totalFiles === 0) {
          if (!silentIfEmpty) {
            const lang = snapshot?.uiLanguage ?? "fr";
            setStatusNotice({ message: getCatalog(lang).trimSpacesNoneFound });
          }
          return;
        }
        setPendingTrimPreview({
          ruleID,
          relativeSubfolderPath,
          preview,
          fromAutoOffer: silentIfEmpty,
        });
      } catch (err: unknown) {
        if (!silentIfEmpty) {
          setClientError(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [snapshot?.uiLanguage],
  );

  const handleRequestCapitalizeFolders = useCallback(
    async (ruleID: string, silentIfEmpty = false) => {
      try {
        const preview = await versoBridge.invoke("previewCapitalizeFolders", { ruleID });
        if (preview.totalFolders === 0 && preview.totalFiles === 0) {
          if (!silentIfEmpty) {
            const lang = snapshot?.uiLanguage ?? "fr";
            setStatusNotice({ message: getCatalog(lang).capitalizeFoldersNoneFound });
          }
          return;
        }
        setPendingCapitalizePreview({ ruleID, preview, fromAutoOffer: silentIfEmpty });
      } catch (err: unknown) {
        if (!silentIfEmpty) {
          setClientError(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [snapshot?.uiLanguage],
  );

  const handleRequestNumberExisting = useCallback(
    async (ruleID: string, relativeSubfolderPath: string | null = null, silentIfEmpty = false) => {
      try {
        const preview = await versoBridge.invoke("previewNumberExisting", {
          ruleID,
          relativeSubfolderPath,
        });
        if (preview.totalFiles === 0) {
          if (!silentIfEmpty) {
            const lang = snapshot?.uiLanguage ?? "fr";
            setStatusNotice({ message: getCatalog(lang).numberExistingNoneFound });
          }
          return;
        }
        setPendingNumberExisting({
          ruleID,
          relativeSubfolderPath,
          preview,
          fromAutoOffer: silentIfEmpty,
        });
      } catch (err: unknown) {
        if (!silentIfEmpty) {
          setClientError(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [snapshot?.uiLanguage],
  );

  const handleOfferPostAddCleanups = useCallback(async (ruleID: string) => {
    const [trimPreview, capPreview, numPreview] = await Promise.all([
      versoBridge
        .invoke("previewWhitespaceCleanup", { ruleID, relativeSubfolderPath: null })
        .catch(() => null),
      versoBridge.invoke("previewCapitalizeFolders", { ruleID }).catch(() => null),
      versoBridge
        .invoke("previewNumberExisting", { ruleID, relativeSubfolderPath: null })
        .catch(() => null),
    ]);

    const hasTrimWork = trimPreview !== null && trimPreview.totalFiles > 0;
    const hasCapWork =
      capPreview !== null && (capPreview.totalFolders > 0 || capPreview.totalFiles > 0);
    const hasNumWork = numPreview !== null && numPreview.totalFiles > 0;

    if (hasTrimWork && trimPreview) {
      if (hasCapWork) queuedCapitalizeRuleIDRef.current = ruleID;
      if (hasNumWork) queuedNumberRuleIDRef.current = ruleID;
      setPendingTrimPreview({
        ruleID,
        relativeSubfolderPath: null,
        preview: trimPreview,
        fromAutoOffer: true,
      });
    } else if (hasCapWork && capPreview) {
      if (hasNumWork) queuedNumberRuleIDRef.current = ruleID;
      setPendingCapitalizePreview({
        ruleID,
        preview: capPreview,
        fromAutoOffer: true,
      });
    } else if (hasNumWork && numPreview) {
      setPendingNumberExisting({
        ruleID,
        relativeSubfolderPath: null,
        preview: numPreview,
        fromAutoOffer: true,
      });
    }
  }, []);

  const drainQueuedNumberOffer = () => {
    const queuedNumID = queuedNumberRuleIDRef.current;
    queuedNumberRuleIDRef.current = null;
    if (queuedNumID) {
      void handleRequestNumberExisting(queuedNumID, null, true);
    }
  };

  const drainQueuedCapitalizeOffer = () => {
    const queuedID = queuedCapitalizeRuleIDRef.current;
    queuedCapitalizeRuleIDRef.current = null;
    if (queuedID) {
      void handleRequestCapitalizeFolders(queuedID, true);
    } else {
      drainQueuedNumberOffer();
    }
  };

  const handleConfirmTrimSpaces = async (selectedKinds: WhitespaceIssueKind[]) => {
    if (!pendingTrimPreview || selectedKinds.length === 0) return;
    const { ruleID, relativeSubfolderPath } = pendingTrimPreview;
    const prevTopID = snapshot?.recentActivity[0]?.id ?? null;
    setPendingTrimPreview(null);
    try {
      const next = await versoBridge.invoke("executeWhitespaceCleanup", {
        ruleID,
        relativeSubfolderPath,
        kinds: selectedKinds,
      });
      applySnapshot(next);
      if (next.recentActivity[0] && next.recentActivity[0].id !== prevTopID) {
        const batchID = next.recentActivity[0].batchID;
        const count = batchID ? next.recentActivity.filter((r) => r.batchID === batchID).length : 1;
        setStatusNotice({
          message:
            next.uiLanguage === "en"
              ? `Cleaned ${count} filename(s).`
              : `${count} nom(s) de fichier nettoyé(s).`,
          canUndo: true,
        });
      }
    } catch (err: unknown) {
      setClientError(err instanceof Error ? err.message : String(err));
    } finally {
      drainQueuedCapitalizeOffer();
    }
  };

  const handleConfirmNumberExisting = async () => {
    if (!pendingNumberExisting) return;
    const { ruleID, relativeSubfolderPath } = pendingNumberExisting;
    const prevTopID = snapshot?.recentActivity[0]?.id ?? null;
    setPendingNumberExisting(null);
    try {
      const next = await versoBridge.invoke("executeNumberExisting", {
        ruleID,
        relativeSubfolderPath,
      });
      applySnapshot(next);
      if (next.recentActivity[0] && next.recentActivity[0].id !== prevTopID) {
        const batchID = next.recentActivity[0].batchID;
        const count = batchID ? next.recentActivity.filter((r) => r.batchID === batchID).length : 1;
        setStatusNotice({
          message:
            next.uiLanguage === "en"
              ? `Numbered ${count} existing file(s).`
              : `${count} fichier(s) existant(s) numéroté(s).`,
          canUndo: true,
        });
      }
    } catch (err: unknown) {
      setClientError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmCapitalizeFolders = async (syncFilenames: boolean) => {
    if (!pendingCapitalizePreview) return;
    const { ruleID } = pendingCapitalizePreview;
    const prevTopID = snapshot?.recentActivity[0]?.id ?? null;
    setPendingCapitalizePreview(null);
    try {
      const next = await versoBridge.invoke("executeCapitalizeFolders", {
        ruleID,
        syncFilenames,
      });
      applySnapshot(next);
      if (next.recentActivity[0] && next.recentActivity[0].id !== prevTopID) {
        const batchID = next.recentActivity[0].batchID;
        const count = batchID ? next.recentActivity.filter((r) => r.batchID === batchID).length : 1;
        setStatusNotice({
          message:
            next.uiLanguage === "en"
              ? `Capitalized folders and synced ${count} filename(s).`
              : `Dossiers uniformisés et ${count} fichier(s) synchronisé(s).`,
          canUndo: true,
        });
      }
    } catch (err: unknown) {
      setClientError(err instanceof Error ? err.message : String(err));
    } finally {
      drainQueuedNumberOffer();
    }
  };

  const handleRevealPath = useCallback(
    async (path: string) => {
      await versoBridge.invoke("revealInFinder", { path }).catch(reportError);
    },
    [reportError],
  );

  const handleCopyPath = useCallback(
    async (path: string) => {
      try {
        await versoBridge.invoke("copyToClipboard", { text: path });
      } catch {
        await navigator.clipboard?.writeText(path);
      }
      const lang = snapshot?.uiLanguage ?? "fr";
      setStatusNotice({ message: getCatalog(lang).pathCopiedNotice });
    },
    [snapshot?.uiLanguage],
  );

  const handleQuickLook = useCallback(
    async (filePath: string) => {
      await versoBridge.invoke("quickLookMedia", { filePath }).catch(reportError);
    },
    [reportError],
  );

  /** Command-Z: reverts the last action, whether it renamed photos or edited them. */
  const handleUndoLatestAction = useCallback(async () => {
    const t = getCatalog(snapshot?.uiLanguage ?? "fr");
    try {
      setStatusNotice(null);
      const undone = await versoBridge.invoke("undoLatestAction");
      if (undone.snapshot) {
        applySnapshot(undone.snapshot);
        setSelectedActivityID(null);
        setInspectedMetadata(null);
        if (!undone.snapshot.lastError) setStatusNotice({ message: t.undoRenameNotice });
      } else if (undone.metadata) {
        publishUpdatedMediaItems(undone.metadata.updatedItems ?? []);
        const failure = describeEditFailure(undone.metadata, t);
        if (failure) setClientError(failure);
        else {
          const count = String(undone.metadata.updatedCount);
          setStatusNotice({ message: t.undoMetadataNotice.replace("{count}", count) });
        }
      } else {
        setStatusNotice({ message: t.undoNothingNotice });
      }
    } catch (err: unknown) {
      reportError(err);
    }
  }, [applySnapshot, reportError, snapshot?.uiLanguage]);

  const handleUndoLatestBatch = useCallback(async () => {
    try {
      setStatusNotice(null);
      const next = await versoBridge.invoke("undoLatestBatch");
      applySnapshot(next);
      setSelectedActivityID(null);
      setInspectedMetadata(null);
    } catch (err: unknown) {
      setClientError(err instanceof Error ? err.message : String(err));
    }
  }, [applySnapshot]);

  const handleUndoRename = useCallback(
    async (recordID?: string | null) => {
      try {
        setStatusNotice(null);
        const next = await versoBridge.invoke("undoRename", { recordID: recordID ?? null });
        applySnapshot(next);
        if (recordID && selectedActivityID === recordID) {
          setSelectedActivityID(null);
          setInspectedMetadata(null);
        }
      } catch (err: unknown) {
        setClientError(err instanceof Error ? err.message : String(err));
      }
    },
    [applySnapshot, selectedActivityID],
  );

  // Listen for native macOS menu bar & keyboard commands.
  useEffect(() => {
    const unsubMenu = versoBridge.onMenuAction((event) => {
      switch (event.action) {
        case "toggleSidebar":
          toggleSidebar();
          break;
        case "toggleInspector":
          toggleInspector();
          break;
        case "scanSelectedRule":
          if (selectedRule) {
            void handleScanNow(selectedRule.id);
          }
          break;
        case "revealSelectedRule":
          if (selectedRule) {
            void handleRevealPath(selectedRule.folderPath);
          }
          break;
        case "quickLookSelected": {
          const activeRec =
            snapshot?.recentActivity.find((a) => a.id === selectedActivityID) ??
            snapshot?.recentActivity[0];
          if (activeRec) {
            void handleQuickLook(activeRec.destinationPath);
          }
          break;
        }
        case "selectRule":
          if (event.addedRuleID) {
            selectRuleAndPersist(event.addedRuleID);
            void handleOfferPostAddCleanups(event.addedRuleID);
          }
          break;
        case "focusSubfolderSearch":
          if (activeTab === "overview") {
            setActiveTab("studio");
            requestAnimationFrame(() => {
              subfolderSearchRef.current?.focus();
              subfolderSearchRef.current?.select();
            });
          } else {
            subfolderSearchRef.current?.focus();
            subfolderSearchRef.current?.select();
          }
          break;
        case "newSubfolder":
          setNewFolderTrigger((n) => n + 1);
          break;
        case "undoLatestAction":
          void handleUndoLatestAction();
          break;
      }
    });

    const handleGlobalKeys = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inEditable = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
      const mod = e.metaKey || e.ctrlKey;

      // Cmd/Ctrl+F: Always opens/focuses Smart Search (switches to Photos Studio if on Overview)
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        if (activeTab === "overview") {
          setActiveTab("studio");
          requestAnimationFrame(() => {
            subfolderSearchRef.current?.focus();
            subfolderSearchRef.current?.select();
          });
        } else if (subfolderSearchRef.current) {
          subfolderSearchRef.current.focus();
          subfolderSearchRef.current.select();
        }
        return;
      }

      // Cmd/Ctrl+,: Standard Apple Settings shortcut
      if (mod && !e.shiftKey && !e.altKey && e.key === ",") {
        e.preventDefault();
        setSettingsOpen((prev) => !prev);
        return;
      }

      // Cmd/Ctrl+1 / 2 / 3: Quick tab switching
      if (mod && !e.shiftKey && !e.altKey && (e.key === "1" || e.key === "2" || e.key === "3")) {
        e.preventDefault();
        if (e.key === "1") setActiveTab("overview");
        if (e.key === "2") setActiveTab("studio");
        if (e.key === "3") setActiveTab("organize");
        return;
      }

      // Cmd/Ctrl+Shift+N: Create new subfolder in Organization view
      if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setActiveTab("organize");
        setSelectedSubfolderPath(null);
        setNewFolderTrigger((n) => n + 1);
        return;
      }

      // Cmd/Ctrl+R: Scan active folder
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "r") {
        if (selectedRule) {
          e.preventDefault();
          void handleScanNow(selectedRule.id);
        }
        return;
      }

      if (!inEditable && mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void handleUndoLatestAction();
        return;
      }

      // Spacebar Quick Look for the selected activity item. In the studio, Space opens the photo.
      if (
        activeTab !== "studio" &&
        !inEditable &&
        e.code === "Space" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        const activeRec = snapshot?.recentActivity.find((a) => a.id === selectedActivityID);
        if (activeRec) {
          e.preventDefault();
          void handleQuickLook(activeRec.destinationPath);
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeys);
    return () => {
      unsubMenu();
      window.removeEventListener("keydown", handleGlobalKeys);
    };
  }, [
    activeTab,
    handleOfferPostAddCleanups,
    handleQuickLook,
    handleRevealPath,
    handleScanNow,
    handleUndoLatestAction,
    selectRuleAndPersist,
    selectedActivityID,
    selectedRule,
    snapshot?.recentActivity,
    toggleInspector,
    toggleSidebar,
  ]);

  // Split-view divider pointer dragging + dynamic viewport clamping so sidebars never crush main-pane
  useEffect(() => {
    const clampRailsToViewport = () => {
      const vw = window.innerWidth;
      const maxSidebar = Math.max(176, Math.min(340, Math.floor(vw * 0.28)));
      const maxInspector = Math.max(220, Math.min(440, Math.floor(vw * 0.3)));
      setSidebarWidth((prev) => Math.min(prev, maxSidebar));
      setInspectorWidth((prev) => Math.min(prev, maxInspector));
    };
    clampRailsToViewport();

    const handleMouseMove = (e: MouseEvent) => {
      const vw = window.innerWidth;
      if (draggingPaneRef.current === "sidebar") {
        const maxSidebar = Math.max(176, Math.min(340, Math.floor(vw * 0.3)));
        const clamped = Math.max(176, Math.min(maxSidebar, e.clientX));
        setSidebarWidth(clamped);
        window.localStorage.setItem(STORAGE_KEYS.sidebarWidth, String(clamped));
      } else if (draggingPaneRef.current === "inspector") {
        const maxInspector = Math.max(220, Math.min(440, Math.floor(vw * 0.32)));
        const clamped = Math.max(220, Math.min(maxInspector, vw - e.clientX));
        setInspectorWidth(clamped);
        window.localStorage.setItem(STORAGE_KEYS.inspectorWidth, String(clamped));
      }
    };
    const handleMouseUp = () => {
      if (draggingPaneRef.current) {
        draggingPaneRef.current = null;
        setDraggingDivider(null);
        document.body.style.removeProperty("cursor");
        document.body.style.removeProperty("user-select");
      }
    };

    window.addEventListener("resize", clampRailsToViewport);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("resize", clampRailsToViewport);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  const handleAddFolder = async () => {
    const prevIDs = new Set(snapshot?.rules.map((r) => r.id) ?? []);
    const next = await runCommand("pickAndAddFolder", { targetMode: "subfolders" });
    const created = next?.rules.find((r) => !prevIDs.has(r.id));
    if (created) {
      selectRuleAndPersist(created.id);
      void handleOfferPostAddCleanups(created.id);
    }
  };

  const handleUpdateRule = async (payload: UpdateRulePayload) => {
    await runCommand("updateRule", payload);
  };

  const handleConfirmRemoveRule = async () => {
    if (!pendingRemoveRule) return;
    const idToRemove = pendingRemoveRule.id;
    setPendingRemoveRule(null);
    await runCommand("removeRule", { ruleID: idToRemove });
  };

  const handleSaveSubfolderOverride = async (payload: SetSubfolderOverridePayload) => {
    await runCommand("setSubfolderOverride", payload);
  };

  const handleResetSubfolderOverride = async (ruleID: string, relativePath: string) => {
    await runCommand("removeSubfolderOverride", { ruleID, relativePath });
  };

  const handleToggleGlobalPause = async () => {
    if (!snapshot) return;
    await runCommand("setGlobalPause", {
      paused: !snapshot.isGloballyPaused,
    });
  };

  const handleToggleShowMenuBarExtra = async (visible: boolean) => {
    await runCommand("setShowMenuBarExtra", { visible });
  };

  const handleToggleLaunchAtLogin = async (enabled: boolean) => {
    await runCommand("setLaunchAtLogin", { enabled });
  };

  const handleChangeLanguage = async (language: UILanguage) => {
    await runCommand("setLanguage", { language });
  };

  const handleSelectActivity = async (record: RenameRecordDTO) => {
    setSelectedActivityID(record.id);
    inspectedActivityRef.current = record.id;
    try {
      const meta = await versoBridge.invoke("inspectMedia", { filePath: record.destinationPath });
      // A slower answer for a row selected before must not replace this one.
      if (inspectedActivityRef.current === record.id) setInspectedMetadata(meta);
    } catch (err: unknown) {
      reportError(err);
    }
  };

  const handleClearActivity = async () => {
    await runCommand("clearActivity");
    setSelectedActivityID(null);
    setInspectedMetadata(null);
  };

  if (!snapshot) {
    return <div className="workbench-shell" />;
  }

  const t = getCatalog(snapshot.uiLanguage);

  const openRuleContextMenu = (e: React.MouseEvent, rule: FolderRuleDTO) => {
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: "scan",
          label: t.scanNow,
          onSelect: () => void handleScanNow(rule.id),
        },
        {
          id: "trim",
          label: t.trimSpacesAction,
          onSelect: () => void handleRequestTrimSpaces(rule.id, null),
        },
        ...(rule.targetMode === "subfolders"
          ? [
              {
                id: "capitalize",
                label: t.capitalizeFoldersAction,
                onSelect: () => void handleRequestCapitalizeFolders(rule.id, false),
              },
            ]
          : []),
        {
          id: "number-existing",
          label: t.numberExistingAction,
          onSelect: () => void handleRequestNumberExisting(rule.id, null),
        },
        {
          id: "copy-path",
          label: t.copyPathAction,
          onSelect: () => void handleCopyPath(rule.folderPath),
        },
        {
          id: "reveal",
          label: t.revealInFinder,
          onSelect: () => void handleRevealPath(rule.folderPath),
        },
        {
          id: "toggle",
          label: rule.isEnabled ? t.pauseRuleAction : t.resumeRuleAction,
          onSelect: () => void handleUpdateRule({ ruleID: rule.id, isEnabled: !rule.isEnabled }),
        },
        { id: "sep-1", separator: true },
        {
          id: "remove",
          label: t.removeFolder,
          destructive: true,
          onSelect: () => setPendingRemoveRule(rule),
        },
      ],
    });
  };

  const openSubfolderContextMenu = (
    e: React.MouseEvent,
    rule: FolderRuleDTO,
    sub: DiscoveredSubfolderDTO,
  ) => {
    const fullPath = joinDisplayPath(rule.folderPath, sub.relativePath);
    const hasCustom =
      sub.customPrefix.length > 0 || sub.isPaused || sub.counterScopeOverride !== null;
    const entries: ContextMenuEntry[] = [
      {
        id: "copy-sub-path",
        label: t.copyPathAction,
        onSelect: () => void handleCopyPath(fullPath),
      },
      {
        id: "reveal-sub",
        label: t.revealInFinder,
        onSelect: () => void handleRevealPath(fullPath),
      },
      ...(sub.detectedSeries && sub.detectedSeries.length > 0
        ? [
            {
              id: "organize-series",
              label: t.seriesOrganizeAction,
              onSelect: () =>
                setOrganizingSeriesTarget({ ruleID: rule.id, relativePath: sub.relativePath }),
            },
          ]
        : []),
      {
        id: "trim-sub",
        label: t.trimSpacesAction,
        onSelect: () => void handleRequestTrimSpaces(rule.id, sub.relativePath),
      },
      {
        id: "number-existing-sub",
        label: t.numberExistingAction,
        onSelect: () => void handleRequestNumberExisting(rule.id, sub.relativePath),
      },
      {
        id: "pause-sub",
        label: sub.isPaused ? t.resumeRuleAction : t.pauseRuleAction,
        onSelect: () =>
          void handleSaveSubfolderOverride({
            ruleID: rule.id,
            relativePath: sub.relativePath,
            customPrefix: sub.customPrefix,
            isPaused: !sub.isPaused,
            counterScopeOverride: sub.counterScopeOverride,
          }),
      },
    ];
    if (hasCustom) {
      entries.push(
        { id: "sep-sub", separator: true },
        {
          id: "reset-sub",
          label: t.resetOverride,
          onSelect: () => void handleResetSubfolderOverride(rule.id, sub.relativePath),
        },
      );
    }
    setContextMenu({ x: e.clientX, y: e.clientY, items: entries });
  };

  const openActivityContextMenu = (e: React.MouseEvent, rec: RenameRecordDTO) => {
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: "ql",
          label: t.quickLookAction,
          onSelect: () => void handleQuickLook(rec.destinationPath),
        },
        {
          id: "reveal-act",
          label: t.revealInFinder,
          onSelect: () => void handleRevealPath(rec.destinationPath),
        },
        {
          id: "copy-name",
          label: t.copyFilenameAction,
          onSelect: () => void navigator.clipboard?.writeText(rec.newFilename),
        },
        { id: "sep-act", separator: true },
        {
          id: "undo-act",
          label: t.undoRenameAction,
          onSelect: () => void handleUndoRename(rec.id),
        },
      ],
    });
  };

  const activeError = clientError ?? snapshot.lastError ?? null;

  const dismissAllErrors = async () => {
    setClientError(null);
    if (snapshot.lastError) {
      try {
        const next = await versoBridge.invoke("dismissError");
        applySnapshot(next);
      } catch (err: unknown) {
        setClientError(err instanceof Error ? err.message : String(err));
      }
    }
  };

  return (
    <div
      className={`workbench-shell ${isWindowActive ? "" : "is-window-inactive"}`}
      onMouseDown={(e) => {
        if (
          e.detail === 1 &&
          isWindowDragCandidate({
            target: e.target,
            button: e.button,
            defaultPrevented: e.defaultPrevented,
            clientX: e.clientX,
            clientY: e.clientY,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            isFullscreen,
          })
        ) {
          void versoBridge.invoke("beginWindowDrag");
        }
      }}
      onDoubleClick={(e) => {
        if (
          shouldZoomWindowOnDoubleClick({
            target: e.target,
            button: e.button,
            defaultPrevented: e.defaultPrevented,
            clientX: e.clientX,
            clientY: e.clientY,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            isFullscreen,
          })
        ) {
          void versoBridge.invoke("zoomWindow");
        }
      }}
    >
      {activeError && (
        <div className="error-toast" role="alert">
          <span>{activeError}</span>
          <button type="button" className="btn btn-ghost" onClick={() => void dismissAllErrors()}>
            ✕
          </button>
        </div>
      )}

      {statusNotice && !activeError && (
        <div
          className="error-toast"
          style={{ borderColor: "var(--color-hairline-strong)" }}
          role="status"
        >
          <span>{statusNotice.message}</span>
          {statusNotice.canUndo && snapshot.recentActivity.length > 0 && (
            <button type="button" className="btn" onClick={() => void handleUndoLatestBatch()}>
              {t.undoRenameAction}
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={() => setStatusNotice(null)}>
            ✕
          </button>
        </div>
      )}

      {updateState?.status === "update_available" && !updateBannerDismissed && !activeError && (
        <div className="error-toast update-toast" role="status">
          <span>
            {t.updateAvailableBanner.replace("{version}", updateState.latestVersion ?? "")}
          </span>
          <a
            href={updateState.releaseUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-primary"
          >
            {t.updateDownloadAction}
          </a>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => setUpdateBannerDismissed(true)}
          >
            ✕
          </button>
        </div>
      )}

      {isDragHovering && (
        <div className="drop-overlay">
          <div className="drop-overlay-card">{t.dropFoldersPrompt}</div>
        </div>
      )}

      {!sidebarCollapsed && (
        <>
          <Sidebar
            width={sidebarWidth}
            snapshot={snapshot}
            t={t}
            selectedRuleID={selectedRule?.id ?? null}
            selectedSubfolderPath={selectedSubfolderPath}
            hasUpdateAvailable={updateState?.status === "update_available"}
            aiProgress={aiProgress}
            onToggleAIIndexPaused={(paused) => {
              void versoBridge
                .invoke("setAIIndexPaused", { paused })
                .then((prog) => setAiProgress(prog))
                .catch(() => {});
            }}
            onSelectRule={selectRuleAndPersist}
            onSelectSubfolder={(ruleID, relPath) => {
              if (ruleID !== selectedRuleID) {
                selectRuleAndPersist(ruleID);
              }
              setSelectedSubfolderPath(relPath);
            }}
            onRuleContextMenu={openRuleContextMenu}
            onAddFolder={handleAddFolder}
            onToggleGlobalPause={handleToggleGlobalPause}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <div
            className={`split-divider ${draggingDivider === "sidebar" ? "is-dragging" : ""}`}
            role="separator"
            aria-orientation="vertical"
            aria-label={t.toggleSidebarTooltip}
            tabIndex={0}
            onMouseDown={(e) => {
              e.preventDefault();
              draggingPaneRef.current = "sidebar";
              setDraggingDivider("sidebar");
              document.body.style.cursor = "col-resize";
              document.body.style.userSelect = "none";
            }}
            onDoubleClick={() => {
              setSidebarWidth(248);
              window.localStorage.setItem(STORAGE_KEYS.sidebarWidth, "248");
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                const delta = e.key === "ArrowRight" ? 12 : -12;
                const maxSidebar = Math.max(
                  176,
                  Math.min(340, Math.floor(window.innerWidth * 0.3)),
                );
                setSidebarWidth((prev) => {
                  const next = Math.max(176, Math.min(maxSidebar, prev + delta));
                  window.localStorage.setItem(STORAGE_KEYS.sidebarWidth, String(next));
                  return next;
                });
              }
            }}
          />
        </>
      )}

      <RuleWorkbench
        rule={selectedRule}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        viewMode={viewMode}
        onChangeViewMode={(next) => {
          setViewMode(next);
          window.localStorage.setItem(STORAGE_KEYS.viewMode, next);
        }}
        selectedSubfolderPath={selectedSubfolderPath}
        onSelectSubfolderPath={setSelectedSubfolderPath}
        language={snapshot.uiLanguage}
        t={t}
        searchInputRef={subfolderSearchRef}
        newFolderTrigger={newFolderTrigger}
        sidebarCollapsed={sidebarCollapsed}
        inspectorCollapsed={inspectorCollapsed}
        undoBatchCount={
          snapshot.recentActivity.length === 0
            ? 0
            : snapshot.recentActivity[0].batchID
              ? snapshot.recentActivity.filter(
                  (r) => r.batchID === snapshot.recentActivity[0].batchID,
                ).length
              : 1
        }
        onUndoLatest={() => void handleUndoLatestBatch()}
        onQuickLook={(path) => void handleQuickLook(path)}
        onStatusNotice={(message) => setStatusNotice({ message })}
        onError={(message) => setClientError(message)}
        onToggleSidebar={toggleSidebar}
        onToggleInspector={toggleInspector}
        onAddFolder={handleAddFolder}
        onUpdateRule={handleUpdateRule}
        onRequestRemoveRule={setPendingRemoveRule}
        onScanNow={handleScanNow}
        onTrimSpaces={(id) => void handleRequestTrimSpaces(id, null)}
        onCapitalizeFolders={(id) => void handleRequestCapitalizeFolders(id, false)}
        onNumberExisting={(id) => void handleRequestNumberExisting(id, null)}
        onNumberExistingSubfolder={(id, rel) => void handleRequestNumberExisting(id, rel)}
        onOpenRootInbox={(id) => void handleOpenRootInbox(id)}
        onCreateSubfolder={(id, name) => void handleCreateSubfolder(id, name)}
        onReauthorizeFolder={handleReauthorizeFolder}
        onOpenPrivacySettings={handleOpenPrivacySettings}
        onRevealPath={handleRevealPath}
        onCopyPath={(p) => void handleCopyPath(p)}
        onSaveSubfolderOverride={handleSaveSubfolderOverride}
        onResetSubfolderOverride={handleResetSubfolderOverride}
        onOpenSeriesOrganizer={(rule, sub) =>
          setOrganizingSeriesTarget({ ruleID: rule.id, relativePath: sub.relativePath })
        }
        onSubfolderContextMenu={openSubfolderContextMenu}
      />

      {!inspectorCollapsed && (
        <>
          <div
            className={`split-divider ${draggingDivider === "inspector" ? "is-dragging" : ""}`}
            role="separator"
            aria-orientation="vertical"
            aria-label={t.toggleInspectorTooltip}
            tabIndex={0}
            onMouseDown={(e) => {
              e.preventDefault();
              draggingPaneRef.current = "inspector";
              setDraggingDivider("inspector");
              document.body.style.cursor = "col-resize";
              document.body.style.userSelect = "none";
            }}
            onDoubleClick={() => {
              setInspectorWidth(300);
              window.localStorage.setItem(STORAGE_KEYS.inspectorWidth, "300");
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                const delta = e.key === "ArrowLeft" ? 12 : -12;
                const maxInspector = Math.max(
                  220,
                  Math.min(440, Math.floor(window.innerWidth * 0.32)),
                );
                setInspectorWidth((prev) => {
                  const next = Math.max(220, Math.min(maxInspector, prev + delta));
                  window.localStorage.setItem(STORAGE_KEYS.inspectorWidth, String(next));
                  return next;
                });
              }
            }}
          />
          <ActivityAndInspector
            width={inspectorWidth}
            activity={snapshot.recentActivity}
            selectedActivityID={selectedActivityID}
            inspectedMetadata={inspectedMetadata}
            t={t}
            onSelectActivity={handleSelectActivity}
            onQuickLook={handleQuickLook}
            onActivityContextMenu={openActivityContextMenu}
            onClearActivity={handleClearActivity}
            onUndoRename={(id) => void handleUndoRename(id)}
            onRevealPath={handleRevealPath}
          />
        </>
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}

      {pendingRemoveRule && (
        <ConfirmDialog
          title={t.confirmRemoveTitle}
          body={t.confirmRemoveBody}
          cancelLabel={t.cancelAction}
          confirmLabel={t.removeFolder}
          onCancel={() => setPendingRemoveRule(null)}
          onConfirm={handleConfirmRemoveRule}
        />
      )}

      {pendingTrimPreview && (
        <WhitespaceCleanupDialog
          ruleID={pendingTrimPreview.ruleID}
          relativeSubfolderPath={pendingTrimPreview.relativeSubfolderPath}
          initialPreview={pendingTrimPreview.preview}
          fromAutoOffer={pendingTrimPreview.fromAutoOffer}
          language={snapshot.uiLanguage}
          t={t}
          onCancel={() => {
            setPendingTrimPreview(null);
            drainQueuedCapitalizeOffer();
          }}
          onConfirm={(kinds) => void handleConfirmTrimSpaces(kinds)}
        />
      )}

      {pendingRootInbox && (
        <InboxTriageDialog
          preview={pendingRootInbox.preview}
          language={snapshot.uiLanguage}
          t={t}
          onAddIgnoredPrefix={async (prefix) => {
            const updated = await versoBridge.invoke("addIgnoredRootPrefix", {
              ruleID: pendingRootInbox.ruleID,
              prefix,
            });
            setPendingRootInbox({ ruleID: pendingRootInbox.ruleID, preview: updated });
          }}
          onRemoveIgnoredPrefix={async (prefix) => {
            const updated = await versoBridge.invoke("removeIgnoredRootPrefix", {
              ruleID: pendingRootInbox.ruleID,
              prefix,
            });
            setPendingRootInbox({ ruleID: pendingRootInbox.ruleID, preview: updated });
          }}
          onCancel={() => setPendingRootInbox(null)}
          onConfirm={(decisions) => void handleConfirmRootInbox(decisions)}
        />
      )}

      {pendingCapitalizePreview && (
        <CapitalizeFoldersDialog
          preview={pendingCapitalizePreview.preview}
          fromAutoOffer={pendingCapitalizePreview.fromAutoOffer}
          language={snapshot.uiLanguage}
          t={t}
          onCancel={() => {
            setPendingCapitalizePreview(null);
            drainQueuedNumberOffer();
          }}
          onConfirm={(syncFilenames) => void handleConfirmCapitalizeFolders(syncFilenames)}
        />
      )}

      {pendingNumberExisting && (
        <div
          className="alert-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="number-existing-title"
          onClick={() => setPendingNumberExisting(null)}
        >
          <div className="alert-dialog trim-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="series-dialog-header">
              <div>
                <h2 id="number-existing-title" className="alert-title">
                  {pendingNumberExisting.fromAutoOffer
                    ? t.numberExistingAutoTitle
                    : t.numberExistingTitle}
                </h2>
                <p className="alert-body" style={{ marginTop: "3px" }}>
                  {snapshot.uiLanguage === "en"
                    ? `${pendingNumberExisting.preview.totalFiles} unnumbered file(s) across ${pendingNumberExisting.preview.affectedDirectories} folder(s). Already-numbered files stay untouched.`
                    : `${pendingNumberExisting.preview.totalFiles} fichier(s) non numéroté(s) dans ${pendingNumberExisting.preview.affectedDirectories} dossier(s). Les fichiers déjà numérotés restent intacts.`}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => setPendingNumberExisting(null)}
              >
                ✕
              </button>
            </div>
            {pendingNumberExisting.preview.samples.length > 0 && (
              <div className="diff-preview-list">
                {pendingNumberExisting.preview.samples.slice(0, 5).map((sample) => (
                  <div key={sample.originalFilename} className="diff-preview-row">
                    <span className="diff-old">{sample.originalFilename}</span>
                    <span className="diff-arrow">→</span>
                    <span className="diff-new">{sample.newFilename}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="alert-buttons">
              <button type="button" className="btn" onClick={() => setPendingNumberExisting(null)}>
                {t.cancelAction}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleConfirmNumberExisting()}
              >
                {t.numberExistingConfirmButton} ({pendingNumberExisting.preview.totalFiles})
              </button>
            </div>
          </div>
        </div>
      )}

      {organizingSeriesTarget &&
        (() => {
          const targetRule = snapshot.rules.find((r) => r.id === organizingSeriesTarget.ruleID);
          const targetSub = targetRule?.discoveredSubfolders.find(
            (s) => s.relativePath === organizingSeriesTarget.relativePath,
          );
          if (!targetRule || !targetSub) return null;
          return (
            <SeriesOrganizerDialog
              rule={targetRule}
              subfolder={targetSub}
              t={t}
              onClose={() => setOrganizingSeriesTarget(null)}
              onSelectActiveSeries={(prefix) => {
                const defaultPrefix = targetSub.detectedPrefix || targetSub.folderName;
                const nextCustom = prefix === defaultPrefix ? "" : prefix;
                void handleSaveSubfolderOverride({
                  ruleID: targetRule.id,
                  relativePath: targetSub.relativePath,
                  customPrefix: nextCustom,
                  isPaused: targetSub.isPaused,
                  counterScopeOverride: targetSub.counterScopeOverride,
                });
              }}
              onExecuted={() => {
                setOrganizingSeriesTarget(null);
                void versoBridge.invoke("getSnapshot").then(applySnapshot);
              }}
            />
          );
        })()}
      {settingsOpen && (
        <SettingsModal
          t={t}
          language={snapshot.uiLanguage}
          appearance={appearance}
          textScale={textScale}
          highContrast={highContrast}
          autoCheckUpdates={autoCheckUpdates}
          showMenuBarExtra={snapshot.showMenuBarExtra}
          launchAtLogin={snapshot.launchAtLoginEnabled}
          updateState={updateState}
          checkingUpdate={checkingUpdate}
          onChangeLanguage={handleChangeLanguage}
          onChangeAppearance={setAppearance}
          onChangeTextScale={setTextScale}
          onToggleHighContrast={setHighContrast}
          onToggleAutoCheckUpdates={(enabled) => {
            setAutoCheckUpdates(enabled);
            window.localStorage.setItem(STORAGE_KEYS.autoCheckUpdates, String(enabled));
          }}
          onToggleShowMenuBarExtra={handleToggleShowMenuBarExtra}
          onToggleLaunchAtLogin={handleToggleLaunchAtLogin}
          onCheckUpdatesNow={() => void handleCheckUpdatesNow()}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
