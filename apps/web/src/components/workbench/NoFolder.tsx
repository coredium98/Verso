import type { TranslationCatalog } from "../../i18n/types";
import { hasNativeToolbar } from "../../utils/platform";
import { PanelToggle } from "./PanelToggle";
import type { WorkbenchPanels } from "./WorkbenchToolbar";

interface NoFolderProps {
  panels: WorkbenchPanels;
  t: TranslationCatalog;
  onAddFolder: () => void;
}

/** What the window shows before the first folder is added. */
export function NoFolder({ panels, t, onAddFolder }: NoFolderProps) {
  return (
    <main className="main-pane">
      {!hasNativeToolbar() && (
        <div className="pane-topbar">
          <div className="glass-capsule">
            <PanelToggle
              side="left"
              label={t.toggleSidebarTooltip}
              isOpen={!panels.sidebarCollapsed}
              onToggle={panels.onToggleSidebar}
            />
          </div>
          <div className="glass-capsule">
            <PanelToggle
              side="right"
              label={t.toggleInspectorTooltip}
              isOpen={!panels.inspectorCollapsed}
              onToggle={panels.onToggleInspector}
            />
          </div>
        </div>
      )}
      <div className="empty-workbench">
        <h2>{t.noFoldersTitle}</h2>
        <p className="muted-note">{t.noFoldersBody}</p>
        <button type="button" className="btn btn-primary" onClick={onAddFolder}>
          + {t.addFolder}
        </button>
      </div>
    </main>
  );
}
