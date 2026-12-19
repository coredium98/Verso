import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CounterScope,
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
  SetSubfolderOverridePayload,
} from "../types/domain";
import type { TranslationCatalog } from "../i18n";
import { joinDisplayPath } from "../utils/platform";

type SubfolderFilterMode = "all" | "custom" | "paused";

interface SubfolderTableProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  selectedSubfolderPrefix?: string | null;
  onSelectSubfolder?: (relativePath: string | null) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  newFolderTrigger?: number;
  onCreateSubfolder?: (ruleID: string, folderName: string) => void;
  onSaveOverride: (payload: SetSubfolderOverridePayload) => void;
  onResetOverride: (ruleID: string, relativePath: string) => void;
  onOpenSeriesOrganizer?: (rule: FolderRuleDTO, sub: DiscoveredSubfolderDTO) => void;
  onNumberExistingSubfolder?: (ruleID: string, relativePath: string) => void;
  onRevealPath: (fullPath: string) => void;
  onCopyPath?: (fullPath: string) => void;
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
  onSelectSubfolder?: (relativePath: string | null) => void;
  onSaveOverride: (payload: SetSubfolderOverridePayload) => void;
  onResetOverride: (ruleID: string, relativePath: string) => void;
  onOpenSeriesOrganizer?: (rule: FolderRuleDTO, sub: DiscoveredSubfolderDTO) => void;
  onNumberExistingSubfolder?: (ruleID: string, relativePath: string) => void;
  onRevealPath: (fullPath: string) => void;
  onCopyPath?: (fullPath: string) => void;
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
  onSelectSubfolder,
  onSaveOverride,
  onResetOverride,
  onOpenSeriesOrganizer,
  onNumberExistingSubfolder,
  onRevealPath,
  onCopyPath,
  onSubfolderContextMenu,
}: SubfolderRowProps) {
  // Pre-fill with the active/detected prefix so non-technical users can directly edit a single letter (e.g. 'e' -> 'd').
  const [draftPrefix, setDraftPrefix] = useState(sub.effectivePrefix);
  const cancelledRef = useRef(false);

  useEffect(() => {
    setDraftPrefix(sub.effectivePrefix);
  }, [sub.effectivePrefix]);

  const commitPrefix = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    const trimmed = draftPrefix.trim();
    if (trimmed === sub.effectivePrefix) {
      return;
    }
    // Clearing the field or restoring the auto-detected / folder default clears customPrefix.
    const defaultPrefix = sub.detectedPrefix || sub.folderName;
    const nextCustom = trimmed.length === 0 || trimmed === defaultPrefix ? "" : trimmed;
    if (nextCustom === sub.customPrefix) {
      setDraftPrefix(sub.effectivePrefix);
      return;
    }
    onSaveOverride({
      ruleID: rule.id,
      relativePath: sub.relativePath,
      customPrefix: nextCustom,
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
  const fullSubPath = joinDisplayPath(rule.folderPath, sub.relativePath);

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
          <div className="subfolder-name-line">
            <button
              type="button"
              className="btn-quiet"
              title={fullSubPath}
              style={{ textAlign: "left", padding: 0, height: "auto" }}
              onClick={() => {
                if (onSelectSubfolder) {
                  onSelectSubfolder(sub.relativePath);
                } else {
                  onRevealPath(fullSubPath);
                }
              }}
            >
              <span className="subfolder-relpath">{sub.relativePath}</span>
            </button>
            {onCopyPath && (
              <button
                type="button"
                className="subfolder-copy-btn"
                title={t.copyPathTooltip}
                aria-label={`${t.copyPathAction} ${sub.relativePath}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCopyPath(fullSubPath);
                }}
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect
                    x="5.5"
                    y="5.5"
                    width="7.5"
                    height="8"
                    rx="1.5"
                    stroke="currentColor"
                    strokeWidth="1.25"
                  />
                  <path
                    d="M10.5 5.5V4C10.5 3.17 9.83 2.5 9 2.5H4C3.17 2.5 2.5 3.17 2.5 4V9.5C2.5 10.33 3.17 11 4 11H5.5"
                    stroke="currentColor"
                    strokeWidth="1.25"
                  />
                </svg>
              </button>
            )}
          </div>
          {sub.detectedSeries && sub.detectedSeries.length >= 2 ? (
            <div className="series-pills-row">
              {sub.detectedSeries.map((series) => {
                const isActive = series.prefix.toLowerCase() === sub.effectivePrefix.toLowerCase();
                return (
                  <button
                    key={`${series.prefix}-${series.separator}`}
                    type="button"
                    className={`series-pill ${isActive ? "is-active" : ""}`}
                    title={`${series.prefix} (${series.fileCount})`}
                    onClick={() => {
                      const defaultPrefix = sub.detectedPrefix || sub.folderName;
                      const nextCustom = series.prefix === defaultPrefix ? "" : series.prefix;
                      onSaveOverride({
                        ruleID: rule.id,
                        relativePath: sub.relativePath,
                        customPrefix: nextCustom,
                        isPaused: sub.isPaused,
                        counterScopeOverride: sub.counterScopeOverride,
                      });
                    }}
                  >
                    <span>{series.prefix}</span>
                    <span className="series-pill-count">{series.fileCount}</span>
                  </button>
                );
              })}
              {onOpenSeriesOrganizer && (
                <button
                  type="button"
                  className="series-organize-link"
                  onClick={() => onOpenSeriesOrganizer(rule, sub)}
                >
                  {t.seriesOrganizeAction}
                </button>
              )}
            </div>
          ) : (
            priorLots.length > 0 && (
              <span className="prior-note">
                {t.priorBatchesLabel}: {priorLots.join(", ")}
              </span>
            )
          )}
        </div>
      </td>
      <td>
        <div className="pattern-input-wrap">
          <input
            type="text"
            className="input-field is-mono"
            style={{ width: "126px" }}
            value={draftPrefix}
            placeholder={sub.folderName}
            aria-label={`${t.colActiveBatchPrefix} ${sub.relativePath}`}
            onChange={(e) => setDraftPrefix(e.target.value)}
            onBlur={commitPrefix}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancelledRef.current = true;
                setDraftPrefix(sub.effectivePrefix);
                e.currentTarget.blur();
              }
            }}
          />
          {sub.isPatternAutoDetected && (
            <span className="auto-tag" title={t.autoDetectedTag}>
              {t.autoDetectedTag}
            </span>
          )}
        </div>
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
          <option value="perPrefix">{t.counterOptionPerPrefix}</option>
          <option value="perFolder">{t.counterOptionPerFolder}</option>
        </select>
      </td>
      <td className="num-cell">
        <div className="files-count-cell">
          <span>{sub.mediaFileCount}</span>
          {(sub.unnumberedFileCount ?? 0) > 0 && onNumberExistingSubfolder && (
            <button
              type="button"
              className="unnumbered-pill"
              title={t.numberExistingAction}
              onClick={() => onNumberExistingSubfolder(rule.id, sub.relativePath)}
            >
              {sub.unnumberedFileCount} {t.unnumberedBadgeSuffix}
            </button>
          )}
        </div>
      </td>
      <td>
        <span className="verso-stamp">{sub.nextSequencePreview}</span>
      </td>
      <td>
        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
          <button
            type="button"
            className="btn btn-quiet"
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
            {sub.isPaused ? t.ruleDisabled : t.ruleEnabled}
          </button>
          {hasCustomSettings && (
            <button
              type="button"
              className="btn btn-quiet"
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
  selectedSubfolderPrefix,
  onSelectSubfolder,
  searchInputRef,
  newFolderTrigger,
  onCreateSubfolder,
  onSaveOverride,
  onResetOverride,
  onOpenSeriesOrganizer,
  onNumberExistingSubfolder,
  onRevealPath,
  onCopyPath,
  onSubfolderContextMenu,
}: SubfolderTableProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<SubfolderFilterMode>("all");
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const newFolderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSearchQuery("");
    setFilterMode("all");
    setIsCreatingFolder(false);
    setNewFolderName("");
  }, [rule.id]);

  useEffect(() => {
    if (newFolderTrigger && newFolderTrigger > 0) {
      setIsCreatingFolder(true);
      setTimeout(() => newFolderInputRef.current?.focus(), 0);
    }
  }, [newFolderTrigger]);

  const submitNewFolder = () => {
    const trimmed = newFolderName.trim();
    if (!trimmed || !onCreateSubfolder) return;
    onCreateSubfolder(rule.id, trimmed);
    setNewFolderName("");
    setIsCreatingFolder(false);
  };

  const filteredSubfolders = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const cleanPrefix = selectedSubfolderPrefix?.trim() || null;
    return rule.discoveredSubfolders.filter((sub) => {
      if (cleanPrefix) {
        const matchesPrefix =
          sub.relativePath === cleanPrefix ||
          sub.relativePath.startsWith(`${cleanPrefix}/`) ||
          sub.relativePath.startsWith(`${cleanPrefix}\\`);
        if (!matchesPrefix) {
          return false;
        }
      }
      if (filterMode === "paused" && !sub.isPaused) {
        return false;
      }
      if (filterMode === "custom") {
        const hasCustom =
          sub.customPrefix.length > 0 || sub.isPaused || sub.counterScopeOverride !== null;
        if (!hasCustom) {
          return false;
        }
      }
      if (!normalizedQuery) {
        return true;
      }
      if (sub.relativePath.toLowerCase().includes(normalizedQuery)) return true;
      if (sub.effectivePrefix.toLowerCase().includes(normalizedQuery)) return true;
      if (sub.detectedPrefix && sub.detectedPrefix.toLowerCase().includes(normalizedQuery)) {
        return true;
      }
      return sub.knownPrefixes.some((p) => p.toLowerCase().includes(normalizedQuery));
    });
  }, [filterMode, rule.discoveredSubfolders, searchQuery, selectedSubfolderPrefix]);

  const totalCount = rule.discoveredSubfolders.length;
  const isFiltered =
    searchQuery.trim().length > 0 ||
    filterMode !== "all" ||
    Boolean(selectedSubfolderPrefix?.trim());

  return (
    <section className="section-block">
      <div className="section-heading-row">
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {selectedSubfolderPrefix && onSelectSubfolder && (
            <button
              type="button"
              className="btn btn-secondary studio-compact-btn"
              onClick={() => onSelectSubfolder(null)}
            >
              ← {t.studioAllFoldersOption}
            </button>
          )}
          <h3 className="section-heading">
            {selectedSubfolderPrefix
              ? `${t.subfoldersTitle} · ${selectedSubfolderPrefix}`
              : t.subfoldersTitle}
          </h3>
          <span className="section-count">
            {isFiltered ? `${filteredSubfolders.length} / ${totalCount}` : totalCount}
          </span>
        </div>

        <div className="subfolder-toolbar">
          {onCreateSubfolder && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setIsCreatingFolder(true);
                setTimeout(() => newFolderInputRef.current?.focus(), 0);
              }}
            >
              + {t.newSubfolderAction}
            </button>
          )}
          {totalCount > 0 && (
            <>
              <input
                ref={searchInputRef}
                type="search"
                className="input-field subfolder-search-input"
                value={searchQuery}
                placeholder={t.filterSubfoldersPlaceholder}
                aria-label={t.filterSubfoldersPlaceholder}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    if (searchQuery) {
                      e.preventDefault();
                      setSearchQuery("");
                    } else {
                      e.currentTarget.blur();
                    }
                  }
                }}
              />
              <div className="segmented" role="group" aria-label={t.subfoldersTitle}>
                <button
                  type="button"
                  aria-pressed={filterMode === "all"}
                  className={`segment-btn ${filterMode === "all" ? "is-active" : ""}`}
                  onClick={() => setFilterMode("all")}
                >
                  {t.filterAll}
                </button>
                <button
                  type="button"
                  aria-pressed={filterMode === "custom"}
                  className={`segment-btn ${filterMode === "custom" ? "is-active" : ""}`}
                  onClick={() => setFilterMode("custom")}
                >
                  {t.filterCustom}
                </button>
                <button
                  type="button"
                  aria-pressed={filterMode === "paused"}
                  className={`segment-btn ${filterMode === "paused" ? "is-active" : ""}`}
                  onClick={() => setFilterMode("paused")}
                >
                  {t.filterPaused}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {isCreatingFolder && (
        <div className="grouped-tray" style={{ padding: "8px 12px" }}>
          <div className="series-inline-controls">
            <input
              ref={newFolderInputRef}
              type="text"
              className="input-field is-mono"
              style={{ flex: 1 }}
              value={newFolderName}
              placeholder={t.newSubfolderPlaceholder}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  submitNewFolder();
                } else if (e.key === "Escape") {
                  setIsCreatingFolder(false);
                  setNewFolderName("");
                }
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={!newFolderName.trim()}
              onClick={submitNewFolder}
            >
              {t.createAction}
            </button>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setIsCreatingFolder(false);
                setNewFolderName("");
              }}
            >
              {t.cancelAction}
            </button>
          </div>
        </div>
      )}

      <div className="grouped-tray">
        {totalCount === 0 ? (
          <div className="form-row">
            <p className="muted-note">{t.subfoldersEmpty}</p>
          </div>
        ) : filteredSubfolders.length === 0 ? (
          <div className="form-row">
            <p className="muted-note">{t.filterNoMatches}</p>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setSearchQuery("");
                setFilterMode("all");
              }}
            >
              {t.clearFilterAction}
            </button>
          </div>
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
              {filteredSubfolders.map((sub) => (
                <SubfolderRow
                  key={sub.relativePath}
                  rule={rule}
                  sub={sub}
                  t={t}
                  onSelectSubfolder={onSelectSubfolder}
                  onSaveOverride={onSaveOverride}
                  onResetOverride={onResetOverride}
                  onOpenSeriesOrganizer={onOpenSeriesOrganizer}
                  onNumberExistingSubfolder={onNumberExistingSubfolder}
                  onRevealPath={onRevealPath}
                  onCopyPath={onCopyPath}
                  onSubfolderContextMenu={onSubfolderContextMenu}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
