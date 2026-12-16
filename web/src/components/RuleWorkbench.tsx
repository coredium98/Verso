import { useEffect, useRef, useState } from "react";
import type {
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
  MediaFilterMode,
  SetSubfolderOverridePayload,
  UpdateRulePayload,
} from "../types/domain";
import type { TranslationCatalog } from "../i18n";
import { SubfolderTable } from "./SubfolderTable";

interface RuleWorkbenchProps {
  rule: FolderRuleDTO | null;
  t: TranslationCatalog;
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onAddFolder: () => void;
  onUpdateRule: (payload: UpdateRulePayload) => void;
  onRequestRemoveRule: (rule: FolderRuleDTO) => void;
  onScanNow: (ruleID: string) => void;
  onRevealPath: (path: string) => void;
  onSaveSubfolderOverride: (payload: SetSubfolderOverridePayload) => void;
  onResetSubfolderOverride: (ruleID: string, relativePath: string) => void;
  onSubfolderContextMenu: (
    event: React.MouseEvent,
    rule: FolderRuleDTO,
    sub: DiscoveredSubfolderDTO,
  ) => void;
}

export function RuleWorkbench({
  rule,
  t,
  sidebarCollapsed,
  inspectorCollapsed,
  onToggleSidebar,
  onToggleInspector,
  onAddFolder,
  onUpdateRule,
  onRequestRemoveRule,
  onScanNow,
  onRevealPath,
  onSaveSubfolderOverride,
  onResetSubfolderOverride,
  onSubfolderContextMenu,
}: RuleWorkbenchProps) {
  const [directPrefixDraft, setDirectPrefixDraft] = useState(rule?.customPrefix ?? "");
  const cancelledRef = useRef(false);

  useEffect(() => {
    setDirectPrefixDraft(rule?.customPrefix ?? "");
  }, [rule?.id, rule?.customPrefix]);

  const toolbar = (
    <div className={`window-toolbar ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`}>
      <div className="toolbar-group">
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          title={t.toggleSidebarTooltip}
          aria-label={t.toggleSidebarTooltip}
          onClick={onToggleSidebar}
        >
          {sidebarCollapsed ? "⇥" : "⇤"}
        </button>
      </div>
      <div className="toolbar-group">
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          title={t.toggleInspectorTooltip}
          aria-label={t.toggleInspectorTooltip}
          onClick={onToggleInspector}
        >
          {inspectorCollapsed ? "⇤" : "⇥"}
        </button>
      </div>
    </div>
  );

  if (!rule) {
    return (
      <main className="main-pane">
        {toolbar}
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

  const commitDirectPrefix = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    const trimmed = directPrefixDraft.trim();
    if (trimmed !== rule.customPrefix) {
      onUpdateRule({ ruleID: rule.id, customPrefix: trimmed });
    }
  };

  const pathSegments = rule.folderPath.split("/").filter(Boolean);

  return (
    <main className="main-pane">
      {toolbar}

      <header className="rule-header">
        <div className="rule-title-group">
          <h1 className="rule-title">{rule.folderName}</h1>
          <div className="path-bar" title={rule.folderPath}>
            {pathSegments.slice(-4).map((seg, idx, arr) => (
              <span key={`${seg}-${idx}`}>
                {idx > 0 && <span className="path-sep">/ </span>}
                <span style={idx === arr.length - 1 ? { color: "var(--color-text-primary)" } : {}}>
                  {seg}
                </span>
              </span>
            ))}
          </div>
        </div>
        <div className="rule-actions">
          <button type="button" className="btn" onClick={() => onScanNow(rule.id)}>
            {t.scanNow}
          </button>
          <button type="button" className="btn" onClick={() => onRevealPath(rule.folderPath)}>
            {t.revealInFinder}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => onUpdateRule({ ruleID: rule.id, isEnabled: !rule.isEnabled })}
          >
            {rule.isEnabled ? `● ${t.ruleEnabled}` : `❚❚ ${t.ruleDisabled}`}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => onRequestRemoveRule(rule)}
          >
            {t.removeFolder}
          </button>
        </div>
      </header>

      <section className="panel-card">
        <div className="panel-header">
          <h2 className="panel-title">{t.sectionModeAndBatch}</h2>
          {rule.targetMode === "directFolder" && (
            <span className="stamp-badge">
              {t.nextStampLabel}: {rule.directNextSequencePreview}
            </span>
          )}
        </div>

        <div className="field-group">
          <span className="field-label">{t.targetModeLabel}</span>
          <div className="choice-grid">
            <button
              type="button"
              aria-pressed={rule.targetMode === "subfolders"}
              className={`choice-card ${rule.targetMode === "subfolders" ? "is-active" : ""}`}
              onClick={() => onUpdateRule({ ruleID: rule.id, targetMode: "subfolders" })}
            >
              <span className="choice-card-head">
                <span className="choice-card-title">{t.targetModeSubfolders}</span>
                {rule.targetMode === "subfolders" && <span className="choice-check">✓</span>}
              </span>
              <span className="choice-card-hint">{t.targetModeSubfoldersHint}</span>
            </button>
            <button
              type="button"
              aria-pressed={rule.targetMode === "directFolder"}
              className={`choice-card ${rule.targetMode === "directFolder" ? "is-active" : ""}`}
              onClick={() => onUpdateRule({ ruleID: rule.id, targetMode: "directFolder" })}
            >
              <span className="choice-card-head">
                <span className="choice-card-title">{t.targetModeDirect}</span>
                {rule.targetMode === "directFolder" && <span className="choice-check">✓</span>}
              </span>
              <span className="choice-card-hint">{t.targetModeDirectHint}</span>
            </button>
          </div>
        </div>

        {rule.targetMode === "directFolder" && (
          <div className="field-group">
            <label className="field-label" htmlFor="direct-prefix-input">
              {t.directPrefixLabel}
            </label>
            <input
              id="direct-prefix-input"
              type="text"
              className="input-field is-mono"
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
                  setDirectPrefixDraft(rule.customPrefix);
                  e.currentTarget.blur();
                }
              }}
            />
          </div>
        )}

        <div className="field-group">
          <span className="field-label">{t.counterScopeLabel}</span>
          <div className="choice-grid">
            <button
              type="button"
              aria-pressed={rule.counterScope === "perPrefix"}
              className={`choice-card ${rule.counterScope === "perPrefix" ? "is-active" : ""}`}
              onClick={() => onUpdateRule({ ruleID: rule.id, counterScope: "perPrefix" })}
            >
              <span className="choice-card-head">
                <span className="choice-card-title">{t.counterScopePerPrefix}</span>
                {rule.counterScope === "perPrefix" && <span className="choice-check">✓</span>}
              </span>
              <span className="choice-card-hint">{t.counterScopePerPrefixHint}</span>
            </button>
            <button
              type="button"
              aria-pressed={rule.counterScope === "perFolder"}
              className={`choice-card ${rule.counterScope === "perFolder" ? "is-active" : ""}`}
              onClick={() => onUpdateRule({ ruleID: rule.id, counterScope: "perFolder" })}
            >
              <span className="choice-card-head">
                <span className="choice-card-title">{t.counterScopePerFolder}</span>
                {rule.counterScope === "perFolder" && <span className="choice-check">✓</span>}
              </span>
              <span className="choice-card-hint">{t.counterScopePerFolderHint}</span>
            </button>
          </div>
        </div>

        <div className="controls-row">
          <div className="field-group">
            <label className="field-label" htmlFor="sep-select">
              {t.separatorLabel}
            </label>
            <select
              id="sep-select"
              className="select-field"
              value={rule.separator}
              onChange={(e) => onUpdateRule({ ruleID: rule.id, separator: e.target.value })}
            >
              <option value="-">- (ABC-1)</option>
              <option value="_">_ (ABC_1)</option>
              <option value=".">. (ABC.1)</option>
              <option value=" "> (ABC 1)</option>
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="pad-select">
              {t.zeroPadLabel}
            </label>
            <select
              id="pad-select"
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

          <div className="field-group" style={{ gridColumn: "span 2" }}>
            <label className="field-label" htmlFor="media-select">
              {t.mediaFilterLabel}
            </label>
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

        <div className="toggles-inline">
          {rule.targetMode === "subfolders" && (
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={rule.includeNestedSubfolders}
                onChange={(e) =>
                  onUpdateRule({ ruleID: rule.id, includeNestedSubfolders: e.target.checked })
                }
              />
              <span>{t.includeNestedLabel}</span>
            </label>
          )}
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={rule.lowercaseExtension}
              onChange={(e) =>
                onUpdateRule({ ruleID: rule.id, lowercaseExtension: e.target.checked })
              }
            />
            <span>{t.lowercaseExtLabel}</span>
          </label>
        </div>
      </section>

      {rule.targetMode === "subfolders" && (
        <SubfolderTable
          rule={rule}
          t={t}
          onSaveOverride={onSaveSubfolderOverride}
          onResetOverride={onResetSubfolderOverride}
          onRevealPath={onRevealPath}
          onSubfolderContextMenu={onSubfolderContextMenu}
        />
      )}
    </main>
  );
}
