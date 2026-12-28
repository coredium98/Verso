import { useEffect, useMemo, useState } from "react";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import type { TranslationCatalog } from "../i18n/types";
import type {
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
  SetSubfolderOverridePayload,
  UILanguage,
} from "../types/domain";
import { joinDisplayPath } from "../utils/platform";
import { buildThumbUrl } from "../utils/thumbUrl";
import { FinderViewSwitcher, type FinderViewMode } from "./FinderViewSwitcher";
import { MediaViewRenderer } from "./MediaViewRenderer";
import { VirtualizedPhotoGrid } from "./VirtualizedPhotoGrid";

interface SubfolderVisualOrganizeProps {
  rule: FolderRuleDTO;
  subfolder: DiscoveredSubfolderDTO;
  viewMode: FinderViewMode;
  onChangeViewMode: (mode: FinderViewMode) => void;
  language: UILanguage;
  t: TranslationCatalog;
  onBackToParent: () => void;
  onQuickLook: (filePath: string) => void;
  onSaveOverride: (payload: SetSubfolderOverridePayload) => void;
  onNumberExisting: (ruleID: string, relativePath: string) => void;
  onOpenSeriesOrganizer: (rule: FolderRuleDTO, subfolder: DiscoveredSubfolderDTO) => void;
  onRevealPath: (path: string) => void;
  onCopyPath: (path: string) => void;
  onError: (message: string) => void;
}

function isFilenameNumbered(filename: string, prefixes: string[], separator: string): boolean {
  const dotIdx = filename.lastIndexOf(".");
  const stem = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  const stemLower = stem.toLowerCase();
  for (const prefix of prefixes) {
    if (!prefix) continue;
    const expected = `${prefix}${separator}`.toLowerCase();
    if (stemLower.startsWith(expected)) {
      const tail = stem.slice(expected.length);
      if (tail.length > 0 && /^\d+$/.test(tail)) {
        return true;
      }
    }
  }
  return false;
}

export function SubfolderVisualOrganize({
  rule,
  subfolder,
  viewMode,
  onChangeViewMode,
  language,
  t,
  onBackToParent,
  onQuickLook,
  onSaveOverride,
  onNumberExisting,
  onOpenSeriesOrganizer,
  onRevealPath,
  onCopyPath,
  onError,
}: SubfolderVisualOrganizeProps) {
  const { items, loading } = useFolderMedia(rule.id, subfolder.relativePath, onError);
  const [prefixDraft, setPrefixDraft] = useState(subfolder.effectivePrefix);

  useEffect(() => {
    setPrefixDraft(subfolder.effectivePrefix);
  }, [subfolder.relativePath, subfolder.effectivePrefix]);

  const activePrefixes = useMemo(() => {
    const set = new Set<string>([subfolder.effectivePrefix, ...(subfolder.knownPrefixes ?? [])]);
    return Array.from(set).filter(Boolean);
  }, [subfolder.effectivePrefix, subfolder.knownPrefixes]);

  const fullSubfolderPath = joinDisplayPath(rule.folderPath, subfolder.relativePath);

  const commitPrefix = () => {
    const cleaned = prefixDraft.trim();
    if (cleaned === subfolder.effectivePrefix) return;
    onSaveOverride({
      ruleID: rule.id,
      relativePath: subfolder.relativePath,
      customPrefix: cleaned === subfolder.folderName ? "" : cleaned,
      isPaused: subfolder.isPaused,
      counterScopeOverride: subfolder.counterScopeOverride,
    });
  };

  const unnumberedCount = subfolder.unnumberedFileCount ?? 0;
  const hasMultipleSeries = (subfolder.detectedSeries?.length ?? 0) > 1;

  return (
    <div className="org-subfolder-view">
      {/* Top breadcrumb & quick folder actions */}
      <div className="overview-drilldown-bar">
        <div className="org-subfolder-heading">
          <button type="button" className="btn btn-secondary" onClick={onBackToParent}>
            {language === "en" ? "← All subfolders" : "← Tous les sous-dossiers"}
          </button>
          <div>
            <strong className="org-subfolder-name">{subfolder.relativePath}</strong>
            <span className="meta-muted"> · {items.length} photo(s)</span>
          </div>
        </div>
        <div className="pane-actions">
          <FinderViewSwitcher value={viewMode} onChange={onChangeViewMode} t={t} />
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => onCopyPath(fullSubfolderPath)}
          >
            {t.copyPathAction}
          </button>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => onRevealPath(fullSubfolderPath)}
          >
            {t.revealInFinder}
          </button>
        </div>
      </div>

      {/* Compact single-row naming strip */}
      <div className="grouped-tray org-naming-strip">
        <div className="org-naming-left">
          <label className="org-naming-field">
            <span className="inspector-label">{language === "en" ? "Prefix" : "Préfixe"}</span>
            <input
              type="text"
              className="input-field is-mono"
              style={{ width: "190px" }}
              value={prefixDraft}
              onChange={(e) => setPrefixDraft(e.target.value)}
              onBlur={commitPrefix}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  setPrefixDraft(subfolder.effectivePrefix);
                  e.currentTarget.blur();
                }
              }}
            />
          </label>
          <div className="org-naming-preview">
            <span className="inspector-label">
              {language === "en" ? "Next file" : "Prochain fichier"}
            </span>
            <span className="preview-pill is-mono">{subfolder.nextSequencePreview}</span>
          </div>
        </div>

        <div className="pane-actions">
          {unnumberedCount > 0 && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNumberExisting(rule.id, subfolder.relativePath)}
            >
              {language === "en"
                ? `Number ${unnumberedCount} photo(s)`
                : `Numéroter ${unnumberedCount} photo(s)`}
            </button>
          )}
          {hasMultipleSeries && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onOpenSeriesOrganizer(rule, subfolder)}
            >
              {language === "en" ? "Organize series…" : "Organiser les séries…"}
            </button>
          )}
          <label className="toolbar-switch-group">
            <span className="toolbar-switch-label">
              {subfolder.isPaused
                ? language === "en"
                  ? "Paused"
                  : "En pause"
                : language === "en"
                  ? "Active"
                  : "Actif"}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={!subfolder.isPaused}
              className="mac-switch"
              onClick={() =>
                onSaveOverride({
                  ruleID: rule.id,
                  relativePath: subfolder.relativePath,
                  customPrefix: subfolder.customPrefix,
                  isPaused: !subfolder.isPaused,
                  counterScopeOverride: subfolder.counterScopeOverride,
                })
              }
            >
              <span className="mac-switch-thumb" />
            </button>
          </label>
        </div>
      </div>

      {/* Individual visual photo contact sheet */}
      {loading && items.length === 0 ? (
        <div className="studio-empty">{language === "en" ? "Loading…" : "Chargement…"}</div>
      ) : items.length === 0 ? (
        <div className="studio-empty">{t.studioEmptyFolder}</div>
      ) : viewMode !== "icons" ? (
        <MediaViewRenderer
          viewMode={viewMode}
          items={items}
          rootFolderName={rule.folderName}
          currentSubfolderPath={subfolder.relativePath}
          language={language}
          t={t}
          getBadge={(item) => {
            const numbered = isFilenameNumbered(item.filename, activePrefixes, rule.separator);
            return {
              label: numbered
                ? language === "en"
                  ? "Numbered"
                  : "Numérotée"
                : language === "en"
                  ? "Unnumbered"
                  : "À numéroter",
              tone: numbered ? "numbered" : "unnumbered",
            };
          }}
          onQuickLook={onQuickLook}
        />
      ) : (
        <VirtualizedPhotoGrid
          scopeKey={`${rule.id}::${subfolder.relativePath}`}
          sections={[
            {
              key: "__org_sub__",
              entries: items.map((item, flatIndex) => ({ item, flatIndex })),
            },
          ]}
          metaHeight={26}
          renderTile={(item) => {
            const numbered = isFilenameNumbered(item.filename, activePrefixes, rule.separator);
            const thumbUrl = buildThumbUrl(item.filePath, 180, { mtime: item.modifiedAtUnixMs });
            return (
              <button
                key={item.filePath}
                type="button"
                className="studio-tile"
                onClick={() => onQuickLook(item.filePath)}
                onDoubleClick={() => onQuickLook(item.filePath)}
              >
                <div className="studio-tile-thumb-wrap">
                  <img
                    src={thumbUrl}
                    alt={item.filename}
                    width={240}
                    height={180}
                    loading="lazy"
                    decoding="async"
                    className="studio-tile-thumb"
                  />
                  {item.isCloudEvicted && (
                    <span className="studio-cloud-badge">{t.cloudOnlyBadge}</span>
                  )}
                  <span className={`org-tile-badge ${numbered ? "is-numbered" : "is-unnumbered"}`}>
                    {numbered
                      ? language === "en"
                        ? "Numbered"
                        : "Numérotée"
                      : language === "en"
                        ? "Unnumbered"
                        : "À numéroter"}
                  </span>
                </div>
                <div className="studio-tile-meta">
                  <span className="studio-tile-name is-mono" title={item.filename}>
                    {item.filename}
                  </span>
                </div>
              </button>
            );
          }}
        />
      )}
    </div>
  );
}
