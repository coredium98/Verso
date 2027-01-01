import { useCallback, useEffect, useRef, useState } from "react";
import { versoBridge } from "./bridge/client";
import { ActivityAndInspector } from "./components/ActivityAndInspector";
import { AppNotices } from "./components/AppNotices";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ContextMenu, type ContextMenuEntry } from "./components/ContextMenu";
import { NameDialog } from "./components/NameDialog";
import { type FinderViewMode } from "./components/FinderViewSwitcher";
import { FolderCleanupDialog } from "./components/FolderCleanupDialog";
import { InboxTriageDialog } from "./components/InboxTriageDialog";
import { RuleWorkbench } from "./components/RuleWorkbench";
import { SeriesOrganizerDialog } from "./components/SeriesOrganizerDialog";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { SplitDivider } from "./components/SplitDivider";
import { useActivitySelection } from "./hooks/useActivitySelection";
import { useAIIndexProgress } from "./hooks/useAIIndexProgress";
import { useAppCommands } from "./hooks/useAppCommands";
import { useAppSnapshot } from "./hooks/useAppSnapshot";
import { useFolderCleanups } from "./hooks/useFolderCleanups";
import { clearMediaScopeCacheForRule, publishUpdatedMediaItems } from "./hooks/useFolderMediaStore";
import { useRootInbox } from "./hooks/useRootInbox";
import { useSplitPane } from "./hooks/useSplitPane";
import { useUpdateCheck } from "./hooks/useUpdateCheck";
import { useWindowState } from "./hooks/useWindowState";
import { getCatalog } from "./i18n";
import { fill } from "./i18n/fill";
import type {
  AlbumActionID,
  AlbumDTO,
  DiscoveredSubfolderDTO,
  FolderActionID,
  FolderRuleDTO,
  RenameRecordDTO,
  SetSubfolderOverridePayload,
  WorkbenchTab,
} from "./types/domain";
import { followUndo } from "./utils/draftStorage";
import { sidebarAlbums } from "./utils/albums";
import { albumMenu, folderMenu, renameMenu, subfolderMenu } from "./utils/contextMenus";
import { readLayout, saveLayout } from "./utils/layoutStorage";
import { describeEditFailure } from "./utils/photoEdits";
import { useNativeMessage } from "./hooks/useNativePhotos";
import { hasNativeToolbar, joinDisplayPath } from "./utils/platform";
import { applyPreferences, followSystemContrast } from "./utils/preferences";
import { sidebarFolderID, sidebarFolders, windowSubtitle } from "./utils/windowState";

function readViewMode(): FinderViewMode {
  const stored = readLayout("viewMode");
  return stored === "list" || stored === "columns" || stored === "gallery" ? stored : "icons";
}

export function App() {
  const {
    snapshot,
    applySnapshot,
    runCommand,
    selectedRule,
    selectRule,
    selectedAlbum,
    selectAlbum,
    selectedSubfolderPath,
    setSelectedSubfolderPath,
    error,
    reportError,
    dismissError,
    notice,
    setNotice,
  } = useAppSnapshot();
  const t = getCatalog(snapshot?.uiLanguage ?? "fr");
  const preferences = snapshot?.preferences;

  const { isActive, isDragHovering, isEditingText } = useWindowState();
  const sidebar = useSplitPane("sidebar");
  const inspector = useSplitPane("inspector");
  const indexing = useAIIndexProgress();
  const updates = useUpdateCheck(preferences?.checksForUpdates ?? false);
  const activity = useActivitySelection(reportError);
  const inbox = useRootInbox(reportError);
  const cleanups = useFolderCleanups({
    t,
    snapshot,
    applySnapshot,
    onNotice: setNotice,
    onError: reportError,
  });

  const [folderTab, setFolderTab] = useState<WorkbenchTab>("overview");
  // An album only has photos. The other tabs go back to the folder.
  const activeTab = selectedAlbum ? "studio" : folderTab;
  const setActiveTab = (tab: WorkbenchTab) => {
    if (tab === "studio" && selectedAlbum) return;
    selectAlbum(null);
    setFolderTab(tab);
  };
  const [viewMode, setViewMode] = useState(readViewMode);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [albumToRename, setAlbumToRename] = useState<AlbumDTO | null>(null);
  const [albumToRemove, setAlbumToRemove] = useState<AlbumDTO | null>(null);
  const [ruleToRemove, setRuleToRemove] = useState<FolderRuleDTO | null>(null);
  const [seriesTarget, setSeriesTarget] = useState<{ ruleID: string; relativePath: string } | null>(
    null,
  );
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuEntry[];
  } | null>(null);
  const [newFolderTrigger, setNewFolderTrigger] = useState(0);
  /** The last selection asked by the native sidebar. */
  const [selectionRequest, setSelectionRequest] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!preferences) return;
    applyPreferences(preferences);
    return followSystemContrast(() => applyPreferences(preferences));
  }, [preferences]);

  // The window around the interface shows its state. On Windows, only the title is used.
  useEffect(() => {
    void versoBridge.invoke("updateWindow", {
      title: selectedAlbum?.name ?? selectedRule?.folderName ?? "",
      subtitle: selectedAlbum
        ? selectedAlbum.search
          ? t.smartAlbumLabel
          : t.albumLabel
        : selectedRule
          ? windowSubtitle(selectedRule, selectedSubfolderPath, t)
          : "",
      activeTab,
      isInspectorVisible: !inspector.isCollapsed,
      isEditingText,
      selectedFolderID:
        selectedAlbum?.id ??
        (selectedRule ? sidebarFolderID(selectedRule.id, selectedSubfolderPath) : ""),
      selectionRequest,
    });
  }, [
    activeTab,
    inspector.isCollapsed,
    isEditingText,
    selectedAlbum,
    selectedRule,
    selectedSubfolderPath,
    selectionRequest,
    t,
  ]);

  const rules = snapshot?.rules;
  useEffect(() => {
    if (!rules || !hasNativeToolbar()) return;
    void versoBridge.invoke("updateWindow", { folders: sidebarFolders(rules, t) });
  }, [rules, t]);

  const albums = snapshot?.albums;
  useEffect(() => {
    if (!albums || !hasNativeToolbar()) return;
    void versoBridge.invoke("updateWindow", { albums: sidebarAlbums(albums, t) });
  }, [albums, t]);

  // Files

  const quickLook = useCallback(
    (filePath: string) => {
      void versoBridge.invoke("quickLookMedia", { filePath }).catch(reportError);
    },
    [reportError],
  );
  const revealPath = useCallback(
    (path: string) => {
      void versoBridge.invoke("revealInFinder", { path }).catch(reportError);
    },
    [reportError],
  );
  const copyPath = async (path: string) => {
    try {
      await versoBridge.invoke("copyToClipboard", { text: path });
    } catch {
      await navigator.clipboard?.writeText(path);
    }
    setNotice({ message: t.pathCopiedNotice });
  };

  // Folders

  const openAddedFolder = (ruleID: string) => {
    selectRule(ruleID);
    void cleanups.offerAll(ruleID);
  };

  const addFolder = async () => {
    const known = new Set(rules?.map((rule) => rule.id));
    const next = await runCommand("pickAndAddFolder", { targetMode: "subfolders" });
    const added = next?.rules.find((rule) => !known.has(rule.id));
    if (added) openAddedFolder(added.id);
  };

  const scanFolder = async (ruleID: string) => {
    const next = await runCommand("scanRuleNow", { ruleID });
    if (!next) return;
    clearMediaScopeCacheForRule(ruleID);
    const scanned = next.rules.find((rule) => rule.id === ruleID);
    if (scanned?.targetMode === "subfolders" && (scanned.rootInboxCount ?? 0) > 0) {
      await inbox.open(ruleID);
    }
  };

  const runFolderAction = (action: FolderActionID, rule: FolderRuleDTO) => {
    switch (action) {
      case "scan":
        return void scanFolder(rule.id);
      case "trimSpaces":
      case "capitalizeFolders":
      case "numberExisting":
        return void cleanups.request(action, rule.id);
      case "copyPath":
        return void copyPath(rule.folderPath);
      case "reveal":
        return revealPath(rule.folderPath);
      case "togglePause":
        return void runCommand("updateRule", { ruleID: rule.id, isEnabled: !rule.isEnabled });
      case "remove":
        return setRuleToRemove(rule);
    }
  };

  const runAlbumAction = (action: AlbumActionID, album: AlbumDTO) => {
    switch (action) {
      case "renameAlbum":
        return setAlbumToRename(album);
      case "removeAlbum":
        return setAlbumToRemove(album);
    }
  };

  const saveSubfolderSettings = (payload: SetSubfolderOverridePayload) =>
    runCommand("setSubfolderOverride", payload);

  const resetSubfolderSettings = (ruleID: string, relativePath: string) =>
    runCommand("removeSubfolderOverride", { ruleID, relativePath });

  // Undo

  const recentActivity = snapshot?.recentActivity ?? [];

  const undoLatestBatch = async () => {
    setNotice(null);
    const next = await runCommand("undoLatestBatch");
    if (!next) return;
    followUndo(recentActivity, next.recentActivity);
    activity.clear();
  };

  const undoRename = async (recordID: string) => {
    setNotice(null);
    const next = await runCommand("undoRename", { recordID });
    if (!next) return;
    followUndo(recentActivity, next.recentActivity);
    if (activity.selectedID === recordID) activity.clear();
  };

  /** Command-Z: reverts the last action, whether it renamed photos or edited them. */
  const undoLatestAction = async () => {
    setNotice(null);
    try {
      const undone = await versoBridge.invoke("undoLatestAction");
      if (undone.snapshot) {
        applySnapshot(undone.snapshot);
        followUndo(recentActivity, undone.snapshot.recentActivity);
        activity.clear();
        if (!undone.snapshot.lastError) setNotice({ message: t.undoRenameNotice });
      } else if (undone.metadata) {
        publishUpdatedMediaItems(undone.metadata.updatedItems ?? []);
        const failure = describeEditFailure(undone.metadata, t);
        if (failure) return reportError(failure);
        const count = String(undone.metadata.updatedCount);
        setNotice({ message: t.undoMetadataNotice.replace("{count}", count) });
      } else {
        setNotice({ message: t.undoNothingNotice });
      }
    } catch (undoError: unknown) {
      reportError(undoError);
    }
  };

  // Menus and shortcuts

  const focusSearch = () => {
    const focus = () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    if (activeTab !== "overview") return focus();
    setActiveTab("studio");
    requestAnimationFrame(focus);
  };

  const checkForUpdatesNow = async () => {
    const { status } = await updates.check();
    // A new version has its own message.
    if (status === "update_available") return;
    const isCurrent = status === "up_to_date";
    setNotice({ message: isCurrent ? t.settingsUpToDateLabel : t.settingsUpdateErrorLabel });
  };

  const showsNativePhotos =
    hasNativeToolbar() && Boolean(selectedRule || selectedAlbum) && activeTab === "studio";
  useNativeMessage("error", hasNativeToolbar() ? error : null, () => void dismissError());
  useNativeMessage("notice", showsNativePhotos ? notice?.message : null, () => setNotice(null));

  const selectedRecord = recentActivity.find((record) => record.id === activity.selectedID);

  useAppCommands({
    selectTab: setActiveTab,
    selectFolder: (ruleID, relativePath, request) => {
      if (albums?.some((album) => album.id === ruleID)) {
        selectAlbum(ruleID);
      } else {
        selectRule(ruleID);
        setSelectedSubfolderPath(relativePath);
      }
      setSelectionRequest(request);
    },
    folderAdded: openAddedFolder,
    runFolderAction: (action, ruleID) => {
      const album = albums?.find((candidate) => candidate.id === ruleID);
      const rule = rules?.find((candidate) => candidate.id === ruleID);
      if (action === "renameAlbum" || action === "removeAlbum") {
        if (album) runAlbumAction(action, album);
      } else if (rule) {
        runFolderAction(action, rule);
      }
    },
    search: focusSearch,
    newSubfolder: () => {
      setActiveTab("organize");
      setSelectedSubfolderPath(null);
      setNewFolderTrigger((count) => count + 1);
    },
    toggleInspector: inspector.toggle,
    toggleSettings: () => setIsSettingsOpen((isOpen) => !isOpen),
    checkForUpdates: () => void checkForUpdatesNow(),
    undo: () => void undoLatestAction(),
    scanOpenFolder:
      selectedRule && !selectedAlbum ? () => void scanFolder(selectedRule.id) : undefined,
    quickLook: () => {
      const record = selectedRecord ?? recentActivity[0];
      if (record) quickLook(record.destinationPath);
    },
    // In the studio, Space opens the photo.
    quickLookWithSpace:
      selectedRecord && activeTab !== "studio"
        ? () => quickLook(selectedRecord.destinationPath)
        : undefined,
  });

  if (!snapshot) {
    return <div className="workbench-shell" />;
  }

  const showMenu = (event: React.MouseEvent, items: ContextMenuEntry[]) =>
    setContextMenu({ x: event.clientX, y: event.clientY, items });

  const showSubfolderMenu = (
    event: React.MouseEvent,
    rule: FolderRuleDTO,
    subfolder: DiscoveredSubfolderDTO,
  ) => {
    const { relativePath, customPrefix, isPaused, counterScopeOverride } = subfolder;
    const fullPath = joinDisplayPath(rule.folderPath, relativePath);
    const target = { ruleID: rule.id, relativePath };
    const items = subfolderMenu(subfolder, t, {
      copyPath: () => void copyPath(fullPath),
      reveal: () => revealPath(fullPath),
      organizeSeries: () => setSeriesTarget(target),
      trimSpaces: () => void cleanups.request("trimSpaces", rule.id, relativePath),
      numberExisting: () => void cleanups.request("numberExisting", rule.id, relativePath),
      togglePause: () => {
        const settings = { customPrefix, isPaused: !isPaused, counterScopeOverride };
        void saveSubfolderSettings({ ...target, ...settings });
      },
      resetSettings: () => void resetSubfolderSettings(rule.id, relativePath),
    });
    showMenu(event, items);
  };

  const showRenameMenu = (event: React.MouseEvent, record: RenameRecordDTO) => {
    const items = renameMenu(t, {
      quickLook: () => quickLook(record.destinationPath),
      reveal: () => revealPath(record.destinationPath),
      copyName: () => void navigator.clipboard?.writeText(record.newFilename),
      undo: () => void undoRename(record.id),
    });
    showMenu(event, items);
  };

  const seriesRule = snapshot.rules.find((rule) => rule.id === seriesTarget?.ruleID);
  const seriesFolder = seriesRule?.discoveredSubfolders.find(
    (subfolder) => subfolder.relativePath === seriesTarget?.relativePath,
  );

  return (
    <div className={`workbench-shell ${isActive ? "" : "is-window-inactive"}`}>
      <AppNotices
        t={t}
        error={hasNativeToolbar() ? null : error}
        notice={showsNativePhotos ? null : notice}
        update={updates.showsBanner ? updates.result : null}
        canUndo={(snapshot?.undoableCount ?? 0) > 0}
        onDismissError={() => void dismissError()}
        onDismissNotice={() => setNotice(null)}
        onDismissUpdate={updates.dismissBanner}
        onUndo={() => void undoLatestBatch()}
      />

      {isDragHovering && (
        <div className="drop-overlay">
          <div className="drop-overlay-card">{t.dropFoldersPrompt}</div>
        </div>
      )}

      {!hasNativeToolbar() && !sidebar.isCollapsed && (
        <>
          <Sidebar
            width={sidebar.width}
            snapshot={snapshot}
            t={t}
            selectedRuleID={selectedAlbum ? null : (selectedRule?.id ?? null)}
            selectedAlbumID={selectedAlbum?.id ?? null}
            onSelectAlbum={selectAlbum}
            onAlbumContextMenu={(event, album) =>
              showMenu(
                event,
                albumMenu(t, (action) => runAlbumAction(action, album)),
              )
            }
            selectedSubfolderPath={selectedSubfolderPath}
            hasUpdateAvailable={updates.isAvailable}
            aiProgress={indexing.progress}
            onToggleAIIndexPaused={indexing.setPaused}
            onSelectRule={selectRule}
            onSelectSubfolder={(ruleID, relativePath) => {
              if (selectedAlbum || ruleID !== selectedRule?.id) selectRule(ruleID);
              setSelectedSubfolderPath(relativePath);
            }}
            onRuleContextMenu={(event, rule) =>
              showMenu(
                event,
                folderMenu(rule, t, (action) => runFolderAction(action, rule)),
              )
            }
            onAddFolder={addFolder}
            onToggleGlobalPause={() =>
              void runCommand("setGlobalPause", { paused: !snapshot.isGloballyPaused })
            }
            onOpenSettings={() => setIsSettingsOpen(true)}
          />
          <SplitDivider pane={sidebar} label={t.toggleSidebarTooltip} />
        </>
      )}

      <RuleWorkbench
        rule={selectedRule}
        albums={snapshot.albums}
        lives={snapshot}
        album={selectedAlbum}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        viewMode={viewMode}
        onChangeViewMode={(next) => {
          setViewMode(next);
          saveLayout("viewMode", next);
        }}
        selectedSubfolderPath={selectedSubfolderPath}
        onSelectSubfolderPath={setSelectedSubfolderPath}
        language={snapshot.uiLanguage}
        t={t}
        searchInputRef={searchInputRef}
        newFolderTrigger={newFolderTrigger}
        sidebarCollapsed={sidebar.isCollapsed}
        inspectorCollapsed={inspector.isCollapsed}
        undoBatchCount={snapshot.undoableCount}
        onUndoLatest={() => void undoLatestBatch()}
        onQuickLook={quickLook}
        runCommand={runCommand}
        onStatusNotice={(message, canUndo) => setNotice({ message, canUndo })}
        onError={reportError}
        onToggleSidebar={sidebar.toggle}
        onToggleInspector={inspector.toggle}
        onAddFolder={addFolder}
        onUpdateRule={(payload) => void runCommand("updateRule", payload)}
        onFolderAction={runFolderAction}
        onNumberExistingSubfolder={(ruleID, relativePath) =>
          void cleanups.request("numberExisting", ruleID, relativePath)
        }
        onOpenRootInbox={(ruleID) => void inbox.open(ruleID)}
        onCreateSubfolder={(ruleID, folderName) =>
          void runCommand("createSubfolder", { ruleID, folderName })
        }
        onReauthorizeFolder={(ruleID) => void runCommand("reauthorizeFolder", { ruleID })}
        onOpenPrivacySettings={() =>
          void versoBridge.invoke("openPrivacySettings").catch(reportError)
        }
        onRevealPath={revealPath}
        onCopyPath={(path) => void copyPath(path)}
        onSaveSubfolderOverride={saveSubfolderSettings}
        onResetSubfolderOverride={resetSubfolderSettings}
        onOpenSeriesOrganizer={(rule, subfolder) =>
          setSeriesTarget({ ruleID: rule.id, relativePath: subfolder.relativePath })
        }
        onSubfolderContextMenu={showSubfolderMenu}
      />

      {/* Beside the photos, the panel on the right describes the chosen photo instead. */}
      {!inspector.isCollapsed && !((selectedRule || selectedAlbum) && activeTab === "studio") && (
        <>
          <SplitDivider pane={inspector} label={t.toggleInspectorTooltip} />
          <ActivityAndInspector
            width={inspector.width}
            activity={recentActivity}
            selectedActivityID={activity.selectedID}
            inspectedMetadata={activity.metadata}
            language={snapshot.uiLanguage}
            t={t}
            onSelectActivity={activity.select}
            onQuickLook={quickLook}
            onActivityContextMenu={showRenameMenu}
            onClearActivity={() => {
              void runCommand("clearActivity").then(activity.clear);
            }}
            onUndoRename={(recordID) => void undoRename(recordID)}
            onRevealPath={revealPath}
          />
        </>
      )}

      {contextMenu && <ContextMenu {...contextMenu} onClose={() => setContextMenu(null)} />}

      {albumToRename && (
        <NameDialog
          title={t.albumRenameTitle}
          label={t.albumNameLabel}
          initialName={albumToRename.name}
          confirmLabel={t.renamePhotoConfirm}
          t={t}
          onClose={() => setAlbumToRename(null)}
          onConfirm={(name) => {
            setAlbumToRename(null);
            void runCommand("renameAlbum", { albumID: albumToRename.id, name });
          }}
        />
      )}

      {albumToRemove && (
        <ConfirmDialog
          title={fill(t.albumRemoveTitle, { name: albumToRemove.name })}
          body={t.albumRemoveBody}
          cancelLabel={t.cancelAction}
          confirmLabel={t.albumRemoveConfirm}
          onCancel={() => setAlbumToRemove(null)}
          onConfirm={() => {
            setAlbumToRemove(null);
            void runCommand("removeAlbum", { albumID: albumToRemove.id });
          }}
        />
      )}

      {ruleToRemove && (
        <ConfirmDialog
          title={t.confirmRemoveTitle}
          body={t.confirmRemoveBody}
          cancelLabel={t.cancelAction}
          confirmLabel={t.removeFolder}
          onCancel={() => setRuleToRemove(null)}
          onConfirm={() => {
            setRuleToRemove(null);
            void runCommand("removeRule", { ruleID: ruleToRemove.id });
          }}
        />
      )}

      <FolderCleanupDialog cleanups={cleanups} t={t} />

      {inbox.pending && (
        <InboxTriageDialog
          preview={inbox.pending.preview}
          t={t}
          onAddIgnoredPrefix={inbox.addIgnoredPrefix}
          onRemoveIgnoredPrefix={inbox.removeIgnoredPrefix}
          onCancel={inbox.close}
          onConfirm={(decisions) => {
            const routing = inbox.take(decisions);
            if (routing) void runCommand("applyRootInboxRouting", routing);
          }}
        />
      )}

      {seriesRule && seriesFolder && (
        <SeriesOrganizerDialog
          rule={seriesRule}
          subfolder={seriesFolder}
          t={t}
          onClose={() => setSeriesTarget(null)}
          onSelectActiveSeries={(prefix) => {
            const defaultPrefix = seriesFolder.detectedPrefix || seriesFolder.folderName;
            void saveSubfolderSettings({
              ruleID: seriesRule.id,
              relativePath: seriesFolder.relativePath,
              customPrefix: prefix === defaultPrefix ? "" : prefix,
              isPaused: seriesFolder.isPaused,
              counterScopeOverride: seriesFolder.counterScopeOverride,
            });
          }}
          onExecuted={() => {
            setSeriesTarget(null);
            void runCommand("getSnapshot");
          }}
        />
      )}

      {isSettingsOpen && (
        <SettingsModal
          t={t}
          language={snapshot.uiLanguage}
          preferences={snapshot.preferences}
          showMenuBarExtra={snapshot.showMenuBarExtra}
          launchAtLogin={snapshot.launchAtLoginEnabled}
          updateState={updates.result}
          checkingUpdate={updates.isChecking}
          onChangeLanguage={(language) => void runCommand("setLanguage", { language })}
          onChangePreferences={(change) => void runCommand("setPreferences", change)}
          onToggleShowMenuBarExtra={(visible) =>
            void runCommand("setShowMenuBarExtra", { visible })
          }
          onToggleLaunchAtLogin={(enabled) => void runCommand("setLaunchAtLogin", { enabled })}
          onCheckUpdatesNow={() => void updates.check()}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}
    </div>
  );
}
