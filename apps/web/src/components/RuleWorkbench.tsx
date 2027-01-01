import { useState } from "react";
import type { TranslationCatalog } from "../i18n";
import type {
  AlbumDTO,
  Lives,
  DiscoveredSubfolderDTO,
  FolderActionID,
  FolderRuleDTO,
  PhotoSourceDTO,
  SetSubfolderOverridePayload,
  UILanguage,
  UpdateRulePayload,
  WorkbenchTab,
} from "../types/domain";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { albumSource } from "../utils/albums";
import { hasNativeToolbar, joinDisplayPath } from "../utils/platform";
import type { FinderViewMode } from "./FinderViewSwitcher";
import { FolderOverview } from "./FolderOverview";
import { SubfolderTable } from "./SubfolderTable";
import { SubfolderVisualOrganize } from "./SubfolderVisualOrganize";
import { VersoStudio } from "./VersoStudio";
import { AlbumWorkbench } from "./workbench/AlbumWorkbench";
import { NoFolder } from "./workbench/NoFolder";
import { RuleSettings } from "./workbench/RuleSettings";
import { WorkbenchBanners } from "./workbench/WorkbenchBanners";
import { WorkbenchToolbar } from "./workbench/WorkbenchToolbar";

interface RuleWorkbenchProps {
  rule: FolderRuleDTO | null;
  albums: AlbumDTO[];
  lives: Lives;
  /** Shown instead of the folder. */
  album: AlbumDTO | null;
  activeTab: WorkbenchTab;
  onChangeTab: (tab: WorkbenchTab) => void;
  viewMode: FinderViewMode;
  onChangeViewMode: (mode: FinderViewMode) => void;
  selectedSubfolderPath: string | null;
  onSelectSubfolderPath: (path: string | null) => void;
  language: UILanguage;
  t: TranslationCatalog;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  newFolderTrigger?: number;
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
  undoBatchCount: number;
  onUndoLatest: () => void;
  onQuickLook: (filePath: string) => void;
  runCommand: RunCommand;
  onStatusNotice: (message: string, canUndo?: boolean) => void;
  onError: (message: string) => void;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onAddFolder: () => void;
  onUpdateRule: (payload: UpdateRulePayload) => void;
  onFolderAction: (action: FolderActionID, rule: FolderRuleDTO) => void;
  onNumberExistingSubfolder: (ruleID: string, relativePath: string) => void;
  onOpenRootInbox: (ruleID: string) => void;
  onCreateSubfolder: (ruleID: string, folderName: string) => void;
  onReauthorizeFolder: (ruleID: string) => void;
  onOpenPrivacySettings: () => void;
  onRevealPath: (path: string) => void;
  onCopyPath: (path: string) => void;
  onSaveSubfolderOverride: (payload: SetSubfolderOverridePayload) => void;
  onResetSubfolderOverride: (ruleID: string, relativePath: string) => void;
  onOpenSeriesOrganizer: (rule: FolderRuleDTO, sub: DiscoveredSubfolderDTO) => void;
  onSubfolderContextMenu: (
    event: React.MouseEvent,
    rule: FolderRuleDTO,
    sub: DiscoveredSubfolderDTO,
  ) => void;
}

/** The folder that is open: its overview, its photos or its settings. */
export function RuleWorkbench({
  rule,
  albums,
  lives,
  album,
  activeTab,
  onChangeTab,
  viewMode,
  onChangeViewMode,
  selectedSubfolderPath,
  onSelectSubfolderPath,
  language,
  t,
  searchInputRef,
  newFolderTrigger,
  sidebarCollapsed,
  inspectorCollapsed,
  undoBatchCount,
  onUndoLatest,
  onQuickLook,
  runCommand,
  onStatusNotice,
  onError,
  onToggleSidebar,
  onToggleInspector,
  onAddFolder,
  onUpdateRule,
  onFolderAction,
  onNumberExistingSubfolder,
  onOpenRootInbox,
  onCreateSubfolder,
  onReauthorizeFolder,
  onOpenPrivacySettings,
  onRevealPath,
  onCopyPath,
  onSaveSubfolderOverride,
  onResetSubfolderOverride,
  onOpenSeriesOrganizer,
  onSubfolderContextMenu,
}: RuleWorkbenchProps) {
  // Kept here: the settings stay open when the person looks at another tab or folder.
  const [openSettings, setOpenSettings] = useState({ main: false, advanced: false });
  const panels = { sidebarCollapsed, inspectorCollapsed, onToggleSidebar, onToggleInspector };
  const studio = (source: PhotoSourceDTO, subfolderPath: string | null) => (
    <VersoStudio
      rule={source}
      albums={albums}
      lives={lives}
      album={album}
      selectedSubfolderPath={subfolderPath}
      onSelectSubfolderPath={onSelectSubfolderPath}
      viewMode={viewMode}
      onChangeViewMode={onChangeViewMode}
      language={language}
      t={t}
      searchInputRef={searchInputRef}
      isEditorVisible={!inspectorCollapsed}
      runCommand={runCommand}
      onQuickLook={onQuickLook}
      onStatusNotice={onStatusNotice}
      onError={onError}
    />
  );
  if (album) {
    return (
      <AlbumWorkbench key={album.id} album={album} panels={panels} t={t}>
        {studio(albumSource(album), null)}
      </AlbumWorkbench>
    );
  }
  if (!rule) return <NoFolder panels={panels} t={t} onAddFolder={onAddFolder} />;

  const activeSubfolder = rule.discoveredSubfolders.find(
    ({ relativePath }) => relativePath === selectedSubfolderPath,
  );

  return (
    <main className="main-pane">
      {!hasNativeToolbar() && (
        <WorkbenchToolbar
          rule={rule}
          activeTab={activeTab}
          activePath={
            selectedSubfolderPath
              ? joinDisplayPath(rule.folderPath, selectedSubfolderPath)
              : rule.folderPath
          }
          undoBatchCount={undoBatchCount}
          panels={panels}
          t={t}
          onChangeTab={onChangeTab}
          onCopyPath={onCopyPath}
          onFolderAction={onFolderAction}
          onUndoLatest={onUndoLatest}
        />
      )}

      <WorkbenchBanners
        rule={rule}
        t={t}
        onReauthorizeFolder={onReauthorizeFolder}
        onOpenPrivacySettings={onOpenPrivacySettings}
        onOpenRootInbox={onOpenRootInbox}
      />

      {activeTab === "studio" || (activeTab === "overview" && hasNativeToolbar()) ? (
        // The Mac app draws the overview itself. The dialogs of its photos are still here.
        studio(rule, selectedSubfolderPath)
      ) : activeTab === "overview" ? (
        <FolderOverview
          rule={rule}
          albums={albums}
          lives={lives}
          selectedSubfolderPath={selectedSubfolderPath}
          onSelectSubfolderPath={onSelectSubfolderPath}
          viewMode={viewMode}
          onChangeViewMode={onChangeViewMode}
          searchInputRef={searchInputRef}
          language={language}
          t={t}
          onQuickLook={onQuickLook}
          onOpenStudio={() => onChangeTab("studio")}
          runCommand={runCommand}
          onStatusNotice={onStatusNotice}
          onError={onError}
        />
      ) : activeSubfolder ? (
        <SubfolderVisualOrganize
          rule={rule}
          subfolder={activeSubfolder}
          viewMode={viewMode}
          onChangeViewMode={onChangeViewMode}
          language={language}
          t={t}
          onBackToParent={() => onSelectSubfolderPath(null)}
          onQuickLook={onQuickLook}
          onSaveOverride={onSaveSubfolderOverride}
          onNumberExisting={onNumberExistingSubfolder}
          onOpenSeriesOrganizer={onOpenSeriesOrganizer}
          onRevealPath={onRevealPath}
          onCopyPath={onCopyPath}
          onError={onError}
        />
      ) : (
        <>
          <RuleSettings
            rule={rule}
            t={t}
            open={openSettings}
            onOpenChange={setOpenSettings}
            onUpdateRule={onUpdateRule}
          />
          {rule.targetMode === "subfolders" && (
            <SubfolderTable
              rule={rule}
              t={t}
              selectedSubfolderPrefix={selectedSubfolderPath}
              onSelectSubfolder={onSelectSubfolderPath}
              searchInputRef={searchInputRef}
              newFolderTrigger={newFolderTrigger}
              onCreateSubfolder={onCreateSubfolder}
              onSaveOverride={onSaveSubfolderOverride}
              onResetOverride={onResetSubfolderOverride}
              onOpenSeriesOrganizer={onOpenSeriesOrganizer}
              onNumberExistingSubfolder={onNumberExistingSubfolder}
              onRevealPath={onRevealPath}
              onCopyPath={onCopyPath}
              onSubfolderContextMenu={onSubfolderContextMenu}
            />
          )}
        </>
      )}
    </main>
  );
}
