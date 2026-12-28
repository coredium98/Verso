import type { ReactNode } from "react";
import type { TranslationCatalog } from "../../i18n/types";
import type { AlbumDTO } from "../../types/domain";
import { hasNativeToolbar } from "../../utils/platform";
import { PanelToggle } from "./PanelToggle";
import type { WorkbenchPanels } from "./WorkbenchToolbar";

interface AlbumWorkbenchProps {
  album: AlbumDTO;
  panels: WorkbenchPanels;
  t: TranslationCatalog;
  children: ReactNode;
}

/** The album that is open. Its photos keep the settings of their own folders. */
export function AlbumWorkbench({ album, panels, t, children }: AlbumWorkbenchProps) {
  return (
    <main className="main-pane">
      {!hasNativeToolbar() && (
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
              <h1 className="pane-title">{album.name}</h1>
              <span className="meta-muted">{album.search ? t.smartAlbumLabel : t.albumLabel}</span>
            </div>
          </div>
          <div className="glass-capsule">
            <PanelToggle
              side="right"
              label={t.toggleInspectorTooltip}
              isOpen={!panels.inspectorCollapsed}
              onToggle={panels.onToggleInspector}
            />
          </div>
        </header>
      )}
      {children}
    </main>
  );
}
