import { useEffect, useRef, useState } from "react";
import type {
  CounterScope,
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
  SetSubfolderOverridePayload,
} from "../types/domain";
import type { TranslationCatalog } from "../i18n";

interface SubfolderTableProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  onSaveOverride: (payload: SetSubfolderOverridePayload) => void;
  onResetOverride: (ruleID: string, relativePath: string) => void;
  onRevealPath: (fullPath: string) => void;
  onSubfolderContextMenu?: (
    event: React.MouseEvent,
    rule: FolderRuleDTO,
    sub: DiscoveredSubfolderDTO,
  ) => void;
}

interface SubfolderRowProps {
  rule: FolderRuleDTO;
  sub: DiscoveredSubfolderDTO;
  t: TranslationCatalog;
  onSaveOverride: (payload: SetSubfolderOverridePayload) => void;
  onResetOverride: (ruleID: string, relativePath: string) => void;
  onRevealPath: (fullPath: string) => void;
  onSubfolderContextMenu?: (
    event: React.MouseEvent,
    rule: FolderRuleDTO,
    sub: DiscoveredSubfolderDTO,
  ) => void;
}

function SubfolderRow({
  rule,
  sub,
  t,
  onSaveOverride,
  onResetOverride,
  onRevealPath,
  onSubfolderContextMenu,
}: SubfolderRowProps) {
  const [draftPrefix, setDraftPrefix] = useState(sub.customPrefix);
  const cancelledRef = useRef(false);

  useEffect(() => {
    setDraftPrefix(sub.customPrefix);
  }, [sub.customPrefix]);

  const commitPrefix = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    const trimmed = draftPrefix.trim();
    if (trimmed === sub.customPrefix) {
      return;
    }
    onSaveOverride({
      ruleID: rule.id,
      relativePath: sub.relativePath,
      customPrefix: trimmed,
      isPaused: sub.isPaused,
      counterScopeOverride: sub.counterScopeOverride,
    });
  };

  const priorLots = sub.knownPrefixes.filter(
    (p) =>
      p.toLowerCase() !== sub.effectivePrefix.toLowerCase() &&
      p.toLowerCase() !== sub.folderName.toLowerCase(),
  );

  const hasCustomSettings =
    sub.customPrefix.length > 0 || sub.isPaused || sub.counterScopeOverride !== null;
  const fullSubPath = `${rule.folderPath}/${sub.relativePath}`;

  return (
    <tr
      onContextMenu={(e) => {
        if (onSubfolderContextMenu) {
          e.preventDefault();
          e.stopPropagation();
          onSubfolderContextMenu(e, rule, sub);
        }
      }}
    >
      <td>
        <div className="subfolder-cell">
          <button
            type="button"
            className="btn-ghost"
            title={fullSubPath}
            style={{ textAlign: "left", padding: 0 }}
            onClick={() => onRevealPath(fullSubPath)}
          >
            <span className="subfolder-relpath">{sub.relativePath}</span>
          </button>
          {priorLots.length > 0 && (
            <div className="prior-row">
              {priorLots.map((lot) => (
                <span key={lot} className="prior-chip">
                  {t.priorBatchesLabel}: {lot}
                </span>
              ))}
            </div>
          )}
        </div>
      </td>
      <td>
        <input
          type="text"
          className="input-field is-mono"
          style={{ width: "136px" }}
          value={draftPrefix}
          placeholder={sub.folderName}
          aria-label={`${t.colActiveBatchPrefix} ${sub.relativePath}`}
          onChange={(e) => setDraftPrefix(e.target.value)}
          onBlur={commitPrefix}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              // Apple HIG Keyboards: Esc cancels active input edit without committing.
              e.preventDefault();
              cancelledRef.current = true;
              setDraftPrefix(sub.customPrefix);
              e.currentTarget.blur();
            }
          }}
        />
      </td>
      <td>
        <select
          className="select-field"
          value={sub.counterScopeOverride ?? "inherit"}
          aria-label={`${t.colCounter} ${sub.relativePath}`}
          onChange={(e) => {
            const val = e.target.value;
            const nextScope: CounterScope | null = val === "inherit" ? null : (val as CounterScope);
            onSaveOverride({
              ruleID: rule.id,
              relativePath: sub.relativePath,
              customPrefix: draftPrefix.trim(),
              isPaused: sub.isPaused,
              counterScopeOverride: nextScope,
            });
          }}
        >
          <option value="inherit">{t.inheritRuleCounter}</option>
          <option value="perPrefix">CDE-1</option>
          <option value="perFolder">CDE-4</option>
        </select>
      </td>
      <td style={{ fontFamily: "var(--font-mono)" }}>{sub.mediaFileCount}</td>
      <td>
        <span className="stamp-badge">{sub.nextSequencePreview}</span>
      </td>
      <td>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() =>
              onSaveOverride({
                ruleID: rule.id,
                relativePath: sub.relativePath,
                customPrefix: draftPrefix.trim(),
                isPaused: !sub.isPaused,
                counterScopeOverride: sub.counterScopeOverride,
              })
            }
          >
            {sub.isPaused ? `❚❚ ${t.ruleDisabled}` : `● ${t.ruleEnabled}`}
          </button>
          {hasCustomSettings && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onResetOverride(rule.id, sub.relativePath)}
            >
              {t.resetOverride}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

export function SubfolderTable({
  rule,
  t,
  onSaveOverride,
  onResetOverride,
  onRevealPath,
  onSubfolderContextMenu,
}: SubfolderTableProps) {
  return (
    <section className="panel-card">
      <div className="panel-header">
        <h3 className="panel-title">{t.subfoldersTitle}</h3>
        <span className="mode-chip">{rule.discoveredSubfolders.length}</span>
      </div>

      {rule.discoveredSubfolders.length === 0 ? (
        <p className="muted-note">{t.subfoldersEmpty}</p>
      ) : (
        <table className="lot-table">
          <thead>
            <tr>
              <th>{t.colSubfolder}</th>
              <th>{t.colActiveBatchPrefix}</th>
              <th>{t.colCounter}</th>
              <th>{t.colFiles}</th>
              <th>{t.colNextStamp}</th>
              <th>{t.colState}</th>
            </tr>
          </thead>
          <tbody>
            {rule.discoveredSubfolders.map((sub) => (
              <SubfolderRow
                key={sub.relativePath}
                rule={rule}
                sub={sub}
                t={t}
                onSaveOverride={onSaveOverride}
                onResetOverride={onResetOverride}
                onRevealPath={onRevealPath}
                onSubfolderContextMenu={onSubfolderContextMenu}
              />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
