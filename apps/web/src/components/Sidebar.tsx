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

function FolderGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M2 4.25C2 3.56 2.56 3 3.25 3H6.1L7.5 4.5H12.75C13.44 4.5 14 5.06 14 5.75V11.75C14 12.44 13.44 13 12.75 13H3.25C2.56 13 2 12.44 2 11.75V4.25Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    </svg>
  );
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
      <div className="sidebar-top">
        <div
          className="wordmark"
          title={snapshot.isGloballyPaused ? t.statusPaused : t.statusWatching}
        >
          <span className={`safelight-led ${snapshot.isGloballyPaused ? "is-paused" : ""}`} />
          <span>{t.appName}</span>
        </div>
        <button type="button" className="btn btn-quiet" onClick={onToggleGlobalPause}>
          {snapshot.isGloballyPaused ? t.resumeAll : t.pauseAll}
        </button>
      </div>

      <div className="sidebar-section">
        <div className="sidebar-section-header">
          <span className="sidebar-section-title">{t.watchedFolders}</span>
          <button
            type="button"
            className="btn btn-quiet"
            title={t.addFolder}
            aria-label={t.addFolder}
            onClick={onAddFolder}
          >
            +
          </button>
        </div>

        <div className="source-list" role="listbox" tabIndex={0} onKeyDown={handleListKeyDown}>
          {snapshot.rules.map((rule: FolderRuleDTO) => {
            const isSelected = rule.id === selectedRuleID;
            const trailingValue =
              rule.targetMode === "subfolders"
                ? String(rule.discoveredSubfolders.length)
                : rule.directNextSequencePreview;
            return (
              <button
                key={rule.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                title={rule.folderPath}
                className={`source-row ${isSelected ? "is-selected" : ""} ${rule.isEnabled ? "" : "is-paused"}`}
                onClick={() => onSelectRule(rule.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectRule(rule.id);
                  onRuleContextMenu(e, rule);
                }}
              >
                <span className="source-row-leading">
                  <span className="source-icon">
                    <FolderGlyph />
                  </span>
                  <span className="source-name">{rule.folderName}</span>
                </span>
                <span className="source-count">
                  {rule.isEnabled ? trailingValue : t.ruleDisabled}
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
          <span>{snapshot.uiLanguage === "en" ? "Language" : "Langue"}</span>
          <div className="segmented" role="group" aria-label="Language">
            <button
              type="button"
              className={`segment-btn ${snapshot.uiLanguage === "fr" ? "is-active" : ""}`}
              onClick={() => onChangeLanguage("fr")}
            >
              FR
            </button>
            <button
              type="button"
              className={`segment-btn ${snapshot.uiLanguage === "en" ? "is-active" : ""}`}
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
