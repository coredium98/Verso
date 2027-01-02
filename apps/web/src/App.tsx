import { useCallback, useEffect, useRef, useState } from "react";
import { versoBridge } from "./bridge/client";
import { ActivityAndInspector } from "./components/ActivityAndInspector";
import { AppNotices } from "./components/AppNotices";
import { ContextMenu, type ContextMenuEntry } from "./components/ContextMenu";
import { NameDialog } from "./components/NameDialog";
import { type FinderViewMode } from "./components/FinderViewSwitcher";
import { FolderCleanupDialog } from "./components/FolderCleanupDialog";
import { IntroductionDialog } from "./components/IntroductionDialog";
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
import { useIntroduction } from "./hooks/useIntroduction";
import { useNewPhotoApps } from "./hooks/useNewPhotoApps";
import { useFolderCleanups } from "./hooks/useFolderCleanups";
import { clearMediaScopeCacheForRule, publishUpdatedMediaItems } from "./hooks/useFolderMediaStore";
import { useRootInbox } from "./hooks/useRootInbox";
import { useSplitPane } from "./hooks/useSplitPane";
import { useUpdateCheck } from "./hooks/useUpdateCheck";
import { useWindowActive } from "./hooks/useWindowActive";
import { getShownCatalog } from "./i18n";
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
import { albumMenu, folderMenu, renameMenu, subfolderMenu } from "./utils/contextMenus";
import { readLayout, saveLayout } from "./utils/layoutStorage";
import { describeEditFailure } from "./utils/photoEdits";
import { joinDisplayPath } from "./utils/paths";
import { applyPreferences, followSystemContrast } from "./utils/preferences";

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
  const t = getShownCatalog(snapshot?.uiLanguage ?? "fr");
  const preferences = snapshot?.preferences;

  const isActive = useWindowActive();
  const sidebar = useSplitPane("sidebar");
  const inspector = useSplitPane("inspector");
  const indexing = useAIIndexProgress();
  const updates = useUpdateCheck(preferences?.checksForUpdates ?? false);
  const introduction = useIntroduction(reportError);
  useNewPhotoApps(t, isActive && snapshot !== null, setNotice, reportError);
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
  const [seriesTarget, setSeriesTarget] = useState<{ ruleID: string; relativePath: string } | null>(
    null,
  );
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuEntry[];
  } | null>(null);
  const [newFolderTrigger, setNewFolderTrigger] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!preferences) return;
    applyPreferences(preferences);
    return followSystemContrast(() => applyPreferences(preferences));
  }, [preferences]);

  const title = selectedAlbum?.name ?? selectedRule?.folderName ?? "";
  useEffect(() => {
    void versoBridge.invoke("setWindowTitle", { title });
  }, [title]);

  const rules = snapshot?.rules;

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

  const addFolder = async () => {
    const known = new Set(rules?.map((rule) => rule.id));
    const next = await runCommand("pickAndAddFolder", { targetMode: "subfolders" });
    const added = next?.rules.find((rule) => !known.has(rule.id));
    if (added) selectRule(added.id);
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

  /** Nothing is asked before: the files stay, and one undo brings the rest back. */
  const removeFolder = async ({ id, folderName: name }: FolderRuleDTO) => {
    const next = await runCommand("removeRule", { ruleID: id });
    if (next) setNotice({ message: fill(t.folderRemovedNotice, { name }), canUndo: true });
  };
  const removeAlbum = async ({ id, name }: AlbumDTO) => {
    const next = await runCommand("removeAlbum", { albumID: id });
    if (next) setNotice({ message: fill(t.albumRemovedNotice, { name }), canUndo: true });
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
        return void removeFolder(rule);
    }
  };

  const runAlbumAction = (action: AlbumActionID, album: AlbumDTO) => {
    switch (action) {
      case "renameAlbum":
        return setAlbumToRename(album);
      case "removeAlbum":
        return void removeAlbum(album);
    }
  };

  const saveSubfolderSettings = (payload: SetSubfolderOverridePayload) =>
    runCommand("setSubfolderOverride", payload);

  const resetSubfolderSettings = (ruleID: string, relativePath: string) =>
    runCommand("removeSubfolderOverride", { ruleID, relativePath });

  // Undo

  const recentActivity = snapshot?.recentActivity ?? [];

  const undoRename = async (recordID: string) => {
    setNotice(null);
    const next = await runCommand("undoRename", { recordID });
    if (!next) return;
    if (activity.selectedID === recordID) activity.clear();
  };

  const undoAt = snapshot?.steps.undoAt;
  const isLatestStep = Boolean(undoAt && notice && Date.parse(undoAt) <= notice.shownAt);

  // A suggestion that was refused leaves the screen: the person can take it back, wherever it was.
  const isAnswer = snapshot?.steps.undo === "answer";
  const isOpen = snapshot !== null;
  const toldAnswerAt = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    const told = toldAnswerAt.current;
    const latest = undoAt ?? "";
    toldAnswerAt.current = told && told > latest ? told : latest;
    if (told !== null && isAnswer && latest > told) {
      setNotice({ message: t.answerKeptNotice, canUndo: true });
    }
  }, [isAnswer, isOpen, setNotice, t, undoAt]);

  /** Shows what an undo or a redo did, whether it renamed photos or edited them. */
  const replay = async (
    command: "undoLatestAction" | "redoLatestAction",
    notices: { files: string; metadata: string; nothing: string },
  ) => {
    setNotice(null);
    try {
      const { snapshot: next, metadata } = await versoBridge.invoke(command);
      if (next) {
        applySnapshot(next);
        activity.clear();
        if (!next.lastError) setNotice({ message: notices.files });
      } else if (metadata) {
        publishUpdatedMediaItems(metadata.updatedItems ?? []);
        const failure = describeEditFailure(metadata, t);
        if (failure) return reportError(failure);
        setNotice({ message: fill(notices.metadata, { count: metadata.updatedCount }) });
      } else {
        setNotice({ message: notices.nothing });
      }
    } catch (replayError: unknown) {
      reportError(replayError);
    }
  };

  const undoLatestAction = () =>
    replay("undoLatestAction", {
      files: t.undoRenameNotice,
      metadata: t.undoMetadataNotice,
      nothing: t.undoNothingNotice,
    });

  const redoLatestAction = () =>
    replay("redoLatestAction", {
      files: t.redoRenameNotice,
      metadata: t.redoMetadataNotice,
      nothing: t.redoNothingNotice,
    });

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

  const hasOpenFolder = Boolean(selectedRule || selectedAlbum);
  const showsActivity = hasOpenFolder && activeTab === "organize";
  const selectedRecord = recentActivity.find((record) => record.id === activity.selectedID);

  useAppCommands({
    selectTab: setActiveTab,
    search: focusSearch,
    newSubfolder: () => {
      setActiveTab("organize");
      setSelectedSubfolderPath(null);
      setNewFolderTrigger((count) => count + 1);
    },
    toggleSettings: () => setIsSettingsOpen((isOpen) => !isOpen),
    undo: () => void undoLatestAction(),
    redo: () => void redoLatestAction(),
    scanOpenFolder:
      selectedRule && !selectedAlbum ? () => void scanFolder(selectedRule.id) : undefined,
    // In the studio, Space opens the photo.
    quickLookWithSpace:
      selectedRecord && showsActivity ? () => quickLook(selectedRecord.destinationPath) : undefined,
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
        error={error}
        notice={notice}
        update={updates.showsBanner ? updates.result : null}
        canUndo={isLatestStep}
        onDismissError={() => void dismissError()}
        onDismissNotice={() => setNotice(null)}
        onDismissUpdate={updates.skipVersion}
        onUndo={() => void undoLatestAction()}
      />

      {!sidebar.isCollapsed && (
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
        nextUndo={snapshot.steps.undo}
        onUndo={() => void undoLatestAction()}
        onQuickLook={quickLook}
        runCommand={runCommand}
        onStatusNotice={(message, canUndo) => setNotice({ message, canUndo })}
        onError={reportError}
        onToggleSidebar={sidebar.toggle}
        onToggleInspector={inspector.toggle}
        onAddFolder={addFolder}
        onUpdateRule={(payload) => void runCommand("updateRule", payload)}
        onForgetFolder={(ruleID, word) => void runCommand("forgetInboxFolder", { ruleID, word })}
        onFolderAction={runFolderAction}
        onNumberExistingSubfolder={(ruleID, relativePath) =>
          void cleanups.request("numberExisting", ruleID, relativePath)
        }
        onOpenRootInbox={(ruleID) => void inbox.open(ruleID)}
        onCreateSubfolder={(ruleID, folderName) =>
          void runCommand("createSubfolder", { ruleID, folderName })
        }
        onReauthorizeFolder={(ruleID) => void runCommand("reauthorizeFolder", { ruleID })}
        onRevealPath={revealPath}
        onCopyPath={(path) => void copyPath(path)}
        onSaveSubfolderOverride={saveSubfolderSettings}
        onResetSubfolderOverride={resetSubfolderSettings}
        onOpenSeriesOrganizer={(rule, subfolder) =>
          setSeriesTarget({ ruleID: rule.id, relativePath: subfolder.relativePath })
        }
        onSubfolderContextMenu={showSubfolderMenu}
      />

      {/* Beside photos, the panel on the right describes the chosen photo instead. */}
      {!inspector.isCollapsed && showsActivity && (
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
            void saveSubfolderSettings({
              ruleID: seriesRule.id,
              relativePath: seriesFolder.relativePath,
              customPrefix: prefix,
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
          onChangeLanguage={(language) => {
            // It would stay in the other language.
            setNotice(null);
            void runCommand("setLanguage", { language });
          }}
          onChangePreferences={(change) => void runCommand("setPreferences", change)}
          onToggleShowMenuBarExtra={(visible) =>
            void runCommand("setShowMenuBarExtra", { visible })
          }
          onToggleLaunchAtLogin={(enabled) => void runCommand("setLaunchAtLogin", { enabled })}
          onContactsChanged={() => void runCommand("getSnapshot")}
          onRestoreSuggestions={() => runCommand("restoreSuggestions")}
          onCheckUpdatesNow={() => void updates.check()}
          onShowIntroduction={introduction.show}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}

      {introduction.shown && snapshot && (
        <IntroductionDialog
          introduction={introduction.shown}
          needsFolder={snapshot.rules.length === 0}
          accentColor={snapshot.preferences.accentColor}
          t={t}
          onChooseFolder={addFolder}
          onClose={introduction.close}
        />
      )}
    </div>
  );
}
