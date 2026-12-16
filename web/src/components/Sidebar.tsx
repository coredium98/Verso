import type { AppSnapshot, FolderRuleDTO, UILanguage } from "../types/domain";
import type { TranslationCatalog } from "../i18n";

interface SidebarProps {
  width: number;
  snapshot: AppSnapshot;
  t: TranslationCatalog;
  selectedRuleID: string | null;
  onSelectRule: (id: string) => void;
  onRuleContextMenu: (event: React.MouseEvent, rule: FolderRuleDTO) => void;
  onAddFolder: () => void;
  onToggleGlobalPause: () => void;
  onToggleShowMenuBarExtra: (visible: boolean) => void;
  onToggleLaunchAtLogin: (enabled: boolean) => void;
  onChangeLanguage: (lang: UILanguage) => void;
}

export function Sidebar({
  width,
  snapshot,
  t,
  selectedRuleID,
  onSelectRule,
  onRuleContextMenu,
  onAddFolder,
  onToggleGlobalPause,
  onToggleShowMenuBarExtra,
  onToggleLaunchAtLogin,
  onChangeLanguage,
}: SidebarProps) {
  const handleListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (snapshot.rules.length === 0) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;

    event.preventDefault();
    const currentIndex = snapshot.rules.findIndex((r) => r.id === selectedRuleID);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex =
      currentIndex < 0 ? 0 : (currentIndex + delta + snapshot.rules.length) % snapshot.rules.length;
    onSelectRule(snapshot.rules[nextIndex].id);
  };

  return (
    <aside className="sidebar" style={{ width: `${width}px` }}>
      <div className="brand-header">
        <div className="brand-mark">
          <span className="brand-title">{t.appName}</span>
          <span className="brand-version">v{snapshot.version}</span>
        </div>
      </div>

      <div className="daemon-bar">
        <div className="status-indicator">
          <span className={`status-dot ${snapshot.isGloballyPaused ? "is-paused" : ""}`} />
          <span>{snapshot.isGloballyPaused ? t.statusPaused : t.statusWatching}</span>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onToggleGlobalPause}>
          {snapshot.isGloballyPaused ? t.resumeAll : t.pauseAll}
        </button>
      </div>

      <button type="button" className="btn btn-primary" onClick={onAddFolder}>
        + {t.addFolder}
      </button>

      <div className="folder-list-section">
        <div className="section-eyebrow">{t.watchedFolders}</div>
        <div className="folder-list" role="listbox" tabIndex={0} onKeyDown={handleListKeyDown}>
          {snapshot.rules.map((rule: FolderRuleDTO) => {
            const isSelected = rule.id === selectedRuleID;
            const subCount = rule.discoveredSubfolders.length;
            const metaText =
              rule.targetMode === "subfolders" ? `${subCount} sub` : rule.directNextSequencePreview;
            return (
              <button
                key={rule.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                title={rule.folderPath}
                className={`folder-item ${isSelected ? "is-selected" : ""}`}
                onClick={() => onSelectRule(rule.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectRule(rule.id);
                  onRuleContextMenu(e, rule);
                }}
              >
                <span className="folder-item-main">
                  <span className="folder-item-name">{rule.folderName}</span>
                  <span className="folder-item-meta">{metaText}</span>
                </span>
                <span className={`mode-chip ${rule.isEnabled ? "" : "is-paused"}`}>
                  {rule.isEnabled
                    ? rule.targetMode === "subfolders"
                      ? "● SUB"
                      : "● DIR"
                    : `❚❚ ${t.ruleDisabled}`}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="sidebar-footer">
        <div className="footer-row">
          <span>{t.showMenuBarExtra}</span>
          <button
            type="button"
            role="switch"
            aria-checked={snapshot.showMenuBarExtra}
            aria-label={t.showMenuBarExtra}
            className="mac-switch"
            onClick={() => onToggleShowMenuBarExtra(!snapshot.showMenuBarExtra)}
          >
            <span className="mac-switch-thumb" />
          </button>
        </div>

        <div className="footer-row">
          <span>{t.launchAtLogin}</span>
          <button
            type="button"
            role="switch"
            aria-checked={snapshot.launchAtLoginEnabled}
            aria-label={t.launchAtLogin}
            className="mac-switch"
            onClick={() => onToggleLaunchAtLogin(!snapshot.launchAtLoginEnabled)}
          >
            <span className="mac-switch-thumb" />
          </button>
        </div>

        <div className="footer-row">
          <span>UI</span>
          <div className="lang-toggle">
            <button
              type="button"
              className={`lang-btn ${snapshot.uiLanguage === "fr" ? "is-active" : ""}`}
              onClick={() => onChangeLanguage("fr")}
            >
              FR
            </button>
            <button
              type="button"
              className={`lang-btn ${snapshot.uiLanguage === "en" ? "is-active" : ""}`}
              onClick={() => onChangeLanguage("en")}
            >
              EN
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
