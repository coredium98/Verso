import { useEffect, useRef, useState } from "react";
import type {
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
  MediaFilterMode,
  SetSubfolderOverridePayload,
  UILanguage,
  UpdateRulePayload,
} from "../types/domain";
import type { TranslationCatalog } from "../i18n";
import { joinDisplayPath, splitPathSegments } from "../utils/platform";
import { type FinderViewMode } from "./FinderViewSwitcher";
import { FolderOverview } from "./FolderOverview";
import { SfIcon } from "./SfIcons";
import { SubfolderTable } from "./SubfolderTable";
import { SubfolderVisualOrganize } from "./SubfolderVisualOrganize";
import { VersoStudio } from "./VersoStudio";

export type WorkbenchTab = "overview" | "organize" | "studio";

interface RuleWorkbenchProps {
  rule: FolderRuleDTO | null;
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
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onAddFolder: () => void;
  onUpdateRule: (payload: UpdateRulePayload) => void;
  onRequestRemoveRule: (rule: FolderRuleDTO) => void;
  onScanNow: (ruleID: string) => void;
  onTrimSpaces: (ruleID: string) => void;
  onCapitalizeFolders: (ruleID: string) => void;
  onNumberExisting: (ruleID: string) => void;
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

export function RuleWorkbench({
  rule,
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
  onStatusNotice,
  onError,
  onToggleSidebar,
  onToggleInspector,
  onAddFolder,
  onUpdateRule,
  onRequestRemoveRule,
  onScanNow,
  onTrimSpaces,
  onCapitalizeFolders,
  onNumberExisting,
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
  const [directPrefixDraft, setDirectPrefixDraft] = useState(rule?.effectiveDirectPrefix ?? "");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showRuleSettings, setShowRuleSettings] = useState(false);

  const activeSubfolder =
    rule && selectedSubfolderPath
      ? (rule.discoveredSubfolders.find((s) => s.relativePath === selectedSubfolderPath) ?? null)
      : null;
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const cancelledRef = useRef(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDirectPrefixDraft(rule?.effectiveDirectPrefix ?? "");
    setMoreMenuOpen(false);
  }, [rule?.id, rule?.effectiveDirectPrefix]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreMenuOpen(false);
    };
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [moreMenuOpen]);

  if (!rule) {
    return (
      <main className="main-pane">
        <div
          className={`pane-topbar ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`}
          data-window-drag="true"
          data-window-zoom="true"
        >
          <div className="glass-capsule">
            <button
              type="button"
              className={`glass-icon-btn ${!sidebarCollapsed ? "is-active" : ""}`}
              title={t.toggleSidebarTooltip}
              aria-label={t.toggleSidebarTooltip}
              onClick={onToggleSidebar}
            >
              <SfIcon name="sidebar.left" size={16} />
            </button>
          </div>
          <div className="glass-capsule">
            <button
              type="button"
              className={`glass-icon-btn ${!inspectorCollapsed ? "is-active" : ""}`}
              title={t.toggleInspectorTooltip}
              aria-label={t.toggleInspectorTooltip}
              onClick={onToggleInspector}
            >
              <SfIcon name="sidebar.right" size={16} />
            </button>
          </div>
        </div>
        <div className="empty-workbench" data-window-drag="true">
          <h2>{t.noFoldersTitle}</h2>
          <p className="muted-note">{t.noFoldersBody}</p>
          <button type="button" className="btn btn-primary" onClick={onAddFolder}>
            + {t.addFolder}
          </button>
        </div>
      </main>
    );
  }

  const commitDirectPrefix = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    const trimmed = directPrefixDraft.trim();
    if (trimmed === rule.effectiveDirectPrefix) {
      return;
    }
    const defaultPrefix = rule.directDetectedPrefix || rule.folderName;
    const nextCustom = trimmed.length === 0 || trimmed === defaultPrefix ? "" : trimmed;
    if (nextCustom !== rule.customPrefix) {
      onUpdateRule({ ruleID: rule.id, customPrefix: nextCustom });
    } else {
      setDirectPrefixDraft(rule.effectiveDirectPrefix);
    }
  };

  const activePath = selectedSubfolderPath
    ? joinDisplayPath(rule.folderPath, selectedSubfolderPath)
    : rule.folderPath;
  const pathSegments = splitPathSegments(activePath);

  return (
    <main className="main-pane">
      <header
        className={`pane-topbar ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`}
        data-window-drag="true"
        data-window-zoom="true"
      >
        <div className="pane-topbar-left">
          <div className="glass-capsule">
            <button
              type="button"
              className={`glass-icon-btn ${!sidebarCollapsed ? "is-active" : ""}`}
              title={t.toggleSidebarTooltip}
              aria-label={t.toggleSidebarTooltip}
              aria-pressed={!sidebarCollapsed}
              onClick={onToggleSidebar}
            >
              <SfIcon name="sidebar.left" size={16} />
            </button>
          </div>
          <div className="pane-title-block">
            <div className="pane-title-line">
              <h1 className="pane-title">{rule.folderName}</h1>
              {rule.targetMode === "directFolder" && (
                <span className="verso-stamp">
                  <span className="verso-stamp-label">{t.nextStampLabel}</span>
                  <span>{rule.directNextSequencePreview}</span>
                </span>
              )}
            </div>
            <button
              type="button"
              className="path-bar path-bar-btn"
              title={t.copyPathTooltip}
              onClick={() => onCopyPath(activePath)}
            >
              <span>{pathSegments.slice(-4).join(" / ")}</span>
              <span className="path-copy-hint">{t.copyPathAction}</span>
            </button>
          </div>
        </div>

        <div className="pane-toolbar-right">
          <div className="glass-capsule" role="tablist" aria-label="Verso mode">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "overview"}
              className={`glass-tab-btn ${activeTab === "overview" ? "is-active" : ""}`}
              onClick={() => onChangeTab("overview")}
            >
              <SfIcon name="square.grid.2x2" size={14} />
              <span>{t.tabOverview}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "studio"}
              className={`glass-tab-btn ${activeTab === "studio" ? "is-active" : ""}`}
              onClick={() => onChangeTab("studio")}
            >
              <SfIcon name="photo.on.rectangle" size={14} />
              <span>{t.tabVersoStudio}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "organize"}
              className={`glass-tab-btn ${activeTab === "organize" ? "is-active" : ""}`}
              onClick={() => onChangeTab("organize")}
            >
              <SfIcon name="slider.horizontal.3" size={14} />
              <span>{t.tabOrganization}</span>
            </button>
          </div>

          <label
            className="toolbar-switch-group"
            title={rule.isEnabled ? t.pauseRuleAction : t.resumeRuleAction}
          >
            <span className="toolbar-switch-label">
              {rule.isEnabled ? t.ruleEnabled : t.ruleDisabled}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={rule.isEnabled}
              aria-label={rule.isEnabled ? t.pauseRuleAction : t.resumeRuleAction}
              className="mac-switch"
              onClick={() => onUpdateRule({ ruleID: rule.id, isEnabled: !rule.isEnabled })}
            >
              <span className="mac-switch-thumb" />
            </button>
          </label>

          <div className="glass-capsule">
            <button
              type="button"
              className="glass-icon-btn"
              title={t.scanNow}
              aria-label={t.scanNow}
              onClick={() => onScanNow(rule.id)}
            >
              <SfIcon name="arrow.clockwise" size={15} />
            </button>

            <button
              type="button"
              className="glass-icon-btn"
              disabled={undoBatchCount === 0}
              title={
                undoBatchCount > 1
                  ? `${t.undoLastActionTooltip} (${undoBatchCount})`
                  : t.undoLastActionTooltip
              }
              aria-label={t.undoRenameAction}
              onClick={onUndoLatest}
            >
              <SfIcon name="arrow.uturn.backward" size={15} />
              {undoBatchCount > 1 && <span>{undoBatchCount}</span>}
            </button>

            <div className="toolbar-menu-anchor" ref={moreMenuRef}>
              <button
                type="button"
                className={`glass-icon-btn ${moreMenuOpen ? "is-active" : ""}`}
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                aria-label={t.moreActionsTooltip}
                title={t.moreActionsTooltip}
                onClick={() => setMoreMenuOpen((prev) => !prev)}
              >
                <SfIcon name="ellipsis" size={15} />
              </button>
              {moreMenuOpen && (
                <div className="toolbar-popover-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="context-menu-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onTrimSpaces(rule.id);
                    }}
                  >
                    {t.trimSpacesAction}…
                  </button>
                  {rule.targetMode === "subfolders" && (
                    <button
                      type="button"
                      role="menuitem"
                      className="context-menu-item"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onCapitalizeFolders(rule.id);
                      }}
                    >
                      {t.capitalizeFoldersAction}…
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="context-menu-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onNumberExisting(rule.id);
                    }}
                  >
                    {t.numberExistingAction}…
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="context-menu-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onCopyPath(rule.folderPath);
                    }}
                  >
                    {t.copyPathAction}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="context-menu-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onRevealPath(rule.folderPath);
                    }}
                  >
                    {t.revealInFinder}
                  </button>
                  <div className="context-menu-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="context-menu-item is-destructive"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onRequestRemoveRule(rule);
                    }}
                  >
                    {t.removeFolder}
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              className={`glass-icon-btn ${!inspectorCollapsed ? "is-active" : ""}`}
              title={t.toggleInspectorTooltip}
              aria-label={t.toggleInspectorTooltip}
              aria-pressed={!inspectorCollapsed}
              onClick={onToggleInspector}
            >
              <SfIcon name="sidebar.right" size={16} />
            </button>
          </div>
        </div>
      </header>

      {rule.needsPermission && (
        <div className="permission-banner" role="alert">
          <span className="muted-note" style={{ color: "var(--color-text-primary)" }}>
            {t.permissionBannerBody}
          </span>
          <div className="pane-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onReauthorizeFolder(rule.id)}
            >
              {t.reauthorizeFolderAction}
            </button>
            <button type="button" className="btn" onClick={onOpenPrivacySettings}>
              {t.openPrivacySettingsAction}
            </button>
          </div>
        </div>
      )}

      {!rule.needsPermission &&
        rule.targetMode === "subfolders" &&
        (rule.rootInboxCount ?? 0) > 0 && (
          <div className="permission-banner" role="status">
            <span className="muted-note" style={{ color: "var(--color-text-primary)" }}>
              {t.inboxDialogTitle} ({rule.rootInboxCount})
            </span>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onOpenRootInbox(rule.id)}
            >
              {t.inboxBannerAction}
            </button>
          </div>
        )}

      {activeTab === "overview" ? (
        <FolderOverview
          rule={rule}
          selectedSubfolderPath={selectedSubfolderPath}
          onSelectSubfolderPath={onSelectSubfolderPath}
          viewMode={viewMode}
          onChangeViewMode={onChangeViewMode}
          searchInputRef={searchInputRef}
          language={language}
          t={t}
          onQuickLook={onQuickLook}
          onOpenStudio={() => onChangeTab("studio")}
          onStatusNotice={onStatusNotice}
          onError={onError}
        />
      ) : activeTab === "studio" ? (
        <VersoStudio
          rule={rule}
          selectedSubfolderPath={selectedSubfolderPath}
          onSelectSubfolderPath={onSelectSubfolderPath}
          viewMode={viewMode}
          onChangeViewMode={onChangeViewMode}
          language={language}
          t={t}
          searchInputRef={searchInputRef}
          onQuickLook={onQuickLook}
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
          <section className="section-block">
            <div className="grouped-tray org-summary-bar">
              <div className="org-summary-copy">
                <strong>
                  {rule.targetMode === "subfolders" ? t.targetModeSubfolders : t.targetModeDirect}
                </strong>
                <span className="meta-muted">
                  {" "}
                  ·{" "}
                  {rule.counterScope === "perPrefix"
                    ? t.counterScopePerPrefix
                    : t.counterScopePerFolder}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                aria-expanded={showRuleSettings}
                onClick={() => setShowRuleSettings((prev) => !prev)}
              >
                {showRuleSettings ? "▾ " : "▸ "}
                {t.sectionModeAndBatch}
              </button>
            </div>

            {showRuleSettings && (
              <div className="grouped-tray" style={{ marginTop: "8px" }}>
                <div className="form-row">
                  <div className="form-row-label">
                    <span className="form-row-title">{t.targetModeLabel}</span>
                    <span className="form-row-hint">
                      {rule.targetMode === "subfolders"
                        ? t.targetModeSubfoldersHint
                        : t.targetModeDirectHint}
                    </span>
                  </div>
                  <div className="form-row-control">
                    <div className="segmented" role="group" aria-label={t.targetModeLabel}>
                      <button
                        type="button"
                        aria-pressed={rule.targetMode === "subfolders"}
                        className={`segment-btn ${rule.targetMode === "subfolders" ? "is-active" : ""}`}
                        onClick={() => onUpdateRule({ ruleID: rule.id, targetMode: "subfolders" })}
                      >
                        {t.targetModeSubfolders}
                      </button>
                      <button
                        type="button"
                        aria-pressed={rule.targetMode === "directFolder"}
                        className={`segment-btn ${rule.targetMode === "directFolder" ? "is-active" : ""}`}
                        onClick={() =>
                          onUpdateRule({ ruleID: rule.id, targetMode: "directFolder" })
                        }
                      >
                        {t.targetModeDirect}
                      </button>
                    </div>
                  </div>
                </div>

                {rule.targetMode === "directFolder" && (
                  <div className="form-row">
                    <label className="form-row-label" htmlFor="direct-prefix-input">
                      <span className="form-row-title">{t.directPrefixLabel}</span>
                    </label>
                    <div className="form-row-control">
                      <div className="pattern-input-wrap">
                        <input
                          id="direct-prefix-input"
                          type="text"
                          className="input-field is-mono"
                          style={{ width: "200px" }}
                          value={directPrefixDraft}
                          placeholder={rule.folderName}
                          onChange={(e) => setDirectPrefixDraft(e.target.value)}
                          onBlur={commitDirectPrefix}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.currentTarget.blur();
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              cancelledRef.current = true;
                              setDirectPrefixDraft(rule.effectiveDirectPrefix);
                              e.currentTarget.blur();
                            }
                          }}
                        />
                        {rule.isDirectPatternAutoDetected && (
                          <span className="auto-tag">{t.autoDetectedTag}</span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="form-row">
                  <div className="form-row-label">
                    <span className="form-row-title">{t.counterScopeLabel}</span>
                    <span className="form-row-hint">
                      {rule.counterScope === "perPrefix"
                        ? t.counterScopePerPrefixHint
                        : t.counterScopePerFolderHint}
                    </span>
                  </div>
                  <div className="form-row-control">
                    <div className="segmented" role="group" aria-label={t.counterScopeLabel}>
                      <button
                        type="button"
                        aria-pressed={rule.counterScope === "perPrefix"}
                        className={`segment-btn ${rule.counterScope === "perPrefix" ? "is-active" : ""}`}
                        onClick={() => onUpdateRule({ ruleID: rule.id, counterScope: "perPrefix" })}
                      >
                        {t.counterScopePerPrefix}
                      </button>
                      <button
                        type="button"
                        aria-pressed={rule.counterScope === "perFolder"}
                        className={`segment-btn ${rule.counterScope === "perFolder" ? "is-active" : ""}`}
                        onClick={() => onUpdateRule({ ruleID: rule.id, counterScope: "perFolder" })}
                      >
                        {t.counterScopePerFolder}
                      </button>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="disclosure-row"
                  aria-expanded={showAdvanced}
                  onClick={() => setShowAdvanced((prev) => !prev)}
                >
                  <span className="disclosure-chevron">{showAdvanced ? "▾" : "▸"}</span>
                  <span>{t.advancedSettingsLabel}</span>
                </button>

                {showAdvanced && (
                  <>
                    <div className="form-row">
                      <div className="form-row-label">
                        <span className="form-row-title">
                          {t.separatorLabel} &amp; {t.zeroPadLabel}
                        </span>
                      </div>
                      <div className="form-row-control">
                        <select
                          aria-label={t.separatorLabel}
                          className="select-field"
                          value={rule.separator}
                          onChange={(e) =>
                            onUpdateRule({ ruleID: rule.id, separator: e.target.value })
                          }
                        >
                          <option value="-">{t.separatorHyphen}</option>
                          <option value="_">{t.separatorUnderscore}</option>
                          <option value=".">{t.separatorDot}</option>
                          <option value=" ">{t.separatorSpace}</option>
                        </select>
                        <select
                          aria-label={t.zeroPadLabel}
                          className="select-field"
                          value={rule.zeroPadDigits}
                          onChange={(e) =>
                            onUpdateRule({ ruleID: rule.id, zeroPadDigits: Number(e.target.value) })
                          }
                        >
                          <option value={1}>1, 2, 3</option>
                          <option value={2}>01, 02, 03</option>
                          <option value={3}>001, 002, 003</option>
                          <option value={4}>0001, 0002</option>
                        </select>
                      </div>
                    </div>

                    <div className="form-row">
                      <label className="form-row-label" htmlFor="media-select">
                        <span className="form-row-title">{t.mediaFilterLabel}</span>
                      </label>
                      <div className="form-row-control">
                        <select
                          id="media-select"
                          className="select-field"
                          value={rule.mediaFilter}
                          onChange={(e) =>
                            onUpdateRule({
                              ruleID: rule.id,
                              mediaFilter: e.target.value as MediaFilterMode,
                            })
                          }
                        >
                          <option value="photosAndVideos">{t.mediaFilterPhotosAndVideos}</option>
                          <option value="photosOnly">{t.mediaFilterPhotosOnly}</option>
                          <option value="videosOnly">{t.mediaFilterVideosOnly}</option>
                          <option value="allFiles">{t.mediaFilterAllFiles}</option>
                        </select>
                      </div>
                    </div>

                    <div className="form-row">
                      <span className="form-row-title">Options</span>
                      <div className="form-row-control" style={{ gap: "16px", flexWrap: "wrap" }}>
                        {rule.targetMode === "subfolders" && (
                          <>
                            <label className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={rule.includeNestedSubfolders}
                                onChange={(e) =>
                                  onUpdateRule({
                                    ruleID: rule.id,
                                    includeNestedSubfolders: e.target.checked,
                                  })
                                }
                              />
                              <span>{t.includeNestedLabel}</span>
                            </label>
                            <label className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={rule.autoNormalizeSubfolders ?? true}
                                onChange={(e) =>
                                  onUpdateRule({
                                    ruleID: rule.id,
                                    autoNormalizeSubfolders: e.target.checked,
                                  })
                                }
                              />
                              <span>{t.autoNormalizeSubfoldersLabel}</span>
                            </label>
                          </>
                        )}
                        <label className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={rule.lowercaseExtension}
                            onChange={(e) =>
                              onUpdateRule({
                                ruleID: rule.id,
                                lowercaseExtension: e.target.checked,
                              })
                            }
                          />
                          <span>{t.lowercaseExtLabel}</span>
                        </label>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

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
