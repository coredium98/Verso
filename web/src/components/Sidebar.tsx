import type { AppSnapshot, FolderRuleDTO, UILanguage } from "../types/domain";
import type { TranslationCatalog } from "../i18n";

interface SidebarProps {
  snapshot: AppSnapshot;
  t: TranslationCatalog;
  selectedRuleID: string | null;
  onSelectRule: (id: string) => void;
  onAddFolder: () => void;
  onToggleGlobalPause: () => void;
  onToggleLaunchAtLogin: (enabled: boolean) => void;
  onChangeLanguage: (lang: UILanguage) => void;
}

export function Sidebar({
  snapshot,
  t,
  selectedRuleID,
  onSelectRule,
  onAddFolder,
  onToggleGlobalPause,
  onToggleLaunchAtLogin,
  onChangeLanguage,
}: SidebarProps) {
  return (
    <aside className="sidebar">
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
        <div className="folder-list">
          {snapshot.rules.map((rule: FolderRuleDTO) => {
            const isSelected = rule.id === selectedRuleID;
            const subCount = rule.discoveredSubfolders.length;
            const metaText =
              rule.targetMode === "subfolders" ? `${subCount} sub` : rule.directNextSequencePreview;
            return (
              <button
                key={rule.id}
                type="button"
                className={`folder-item ${isSelected ? "is-selected" : ""}`}
                onClick={() => onSelectRule(rule.id)}
              >
                <span className="folder-item-main">
                  <span className="folder-item-name">{rule.folderName}</span>
                  <span className="folder-item-meta">{metaText}</span>
                </span>
                <span className={`mode-chip ${rule.isEnabled ? "" : "is-paused"}`}>
                  {rule.isEnabled
                    ? rule.targetMode === "subfolders"
                      ? "SUB"
                      : "DIR"
                    : t.ruleDisabled}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="sidebar-footer">
        <label className="checkbox-label footer-row">
          <span>{t.launchAtLogin}</span>
          <input
            type="checkbox"
            checked={snapshot.launchAtLoginEnabled}
            onChange={(e) => onToggleLaunchAtLogin(e.target.checked)}
          />
        </label>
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
