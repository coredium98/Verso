import type { TranslationCatalog } from "../../i18n/types";
import type { FolderActionID, FolderRuleDTO, WorkbenchTab } from "../../types/domain";
import { splitPathSegments } from "../../utils/platform";
import { SfIcon, type SfIconName } from "../SfIcons";
import { FolderActionsMenu } from "./FolderActionsMenu";
import { PanelToggle } from "./PanelToggle";

/** A long path only shows its end. */
const MAX_PATH_SEGMENTS = 4;

export interface WorkbenchPanels {
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
}

interface WorkbenchToolbarProps {
  rule: FolderRuleDTO;
  activeTab: WorkbenchTab;
  activePath: string;
  undoBatchCount: number;
  panels: WorkbenchPanels;
  t: TranslationCatalog;
  onChangeTab: (tab: WorkbenchTab) => void;
  onCopyPath: (path: string) => void;
  onFolderAction: (action: FolderActionID, rule: FolderRuleDTO) => void;
  onUndoLatest: () => void;
}

/** The bar above the folder, on systems where the window has no native toolbar. */
export function WorkbenchToolbar({
  rule,
  activeTab,
  activePath,
  undoBatchCount,
  panels,
  t,
  onChangeTab,
  onCopyPath,
  onFolderAction,
  onUndoLatest,
}: WorkbenchToolbarProps) {
  const tabs: Array<{ id: WorkbenchTab; icon: SfIconName; label: string }> = [
    { id: "overview", icon: "square.grid.2x2", label: t.tabOverview },
    { id: "studio", icon: "photo.on.rectangle", label: t.tabVersoStudio },
    { id: "organize", icon: "slider.horizontal.3", label: t.tabOrganization },
  ];
  const hasManyUndos = undoBatchCount > 1;
  const pauseLabel = rule.isEnabled ? t.pauseRuleAction : t.resumeRuleAction;

  return (
    <header className="pane-topbar">
      <div className="pane-topbar-left">
        <div className="glass-capsule">
          <PanelToggle
            side="left"
            label={t.toggleSidebarTooltip}
            isOpen={!panels.sidebarCollapsed}
            onToggle={panels.onToggleSidebar}
          />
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
            <span>{splitPathSegments(activePath).slice(-MAX_PATH_SEGMENTS).join(" / ")}</span>
            <span className="path-copy-hint">{t.copyPathAction}</span>
          </button>
        </div>
      </div>

      <div className="pane-toolbar-right">
        <div className="glass-capsule" role="tablist" aria-label={t.viewTabsLabel}>
          {tabs.map(({ id, icon, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className={`glass-tab-btn ${activeTab === id ? "is-active" : ""}`}
              onClick={() => onChangeTab(id)}
            >
              <SfIcon name={icon} size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <label className="toolbar-switch-group" title={pauseLabel}>
          <span className="toolbar-switch-label">
            {rule.isEnabled ? t.ruleEnabled : t.ruleDisabled}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={rule.isEnabled}
            aria-label={pauseLabel}
            className="mac-switch"
            onClick={() => onFolderAction("togglePause", rule)}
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
            onClick={() => onFolderAction("scan", rule)}
          >
            <SfIcon name="arrow.clockwise" size={15} />
          </button>
          <button
            type="button"
            className="glass-icon-btn"
            disabled={undoBatchCount === 0}
            title={
              hasManyUndos
                ? `${t.undoLastActionTooltip} (${undoBatchCount})`
                : t.undoLastActionTooltip
            }
            aria-label={t.undoRenameAction}
            onClick={onUndoLatest}
          >
            <SfIcon name="arrow.uturn.backward" size={15} />
            {hasManyUndos && <span>{undoBatchCount}</span>}
          </button>
          <FolderActionsMenu
            key={rule.id}
            rule={rule}
            t={t}
            onAction={(action) => onFolderAction(action, rule)}
          />
          <PanelToggle
            side="right"
            label={t.toggleInspectorTooltip}
            isOpen={!panels.inspectorCollapsed}
            onToggle={panels.onToggleInspector}
          />
        </div>
      </div>
    </header>
  );
}
