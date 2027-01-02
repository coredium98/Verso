import { useMemo, useRef } from "react";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
  SetSubfolderOverridePayload,
  UILanguage,
} from "../types/domain";
import { joinDisplayPath } from "../utils/paths";
import { buildThumbUrl } from "../utils/thumbUrl";
import { ActionBar } from "./ActionBar";
import { BackButton } from "./BackButton";
import { FinderViewSwitcher, type FinderViewMode } from "./FinderViewSwitcher";
import { MediaViewRenderer } from "./MediaViewRenderer";
import { VirtualizedPhotoGrid } from "./VirtualizedPhotoGrid";
import { useScopedState } from "../hooks/useScopedState";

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
  const [prefixDraft, setPrefixDraft] = useScopedState(
    `${subfolder.relativePath}::${subfolder.effectivePrefix}`,
    subfolder.effectivePrefix,
  );

  const gridSections = useMemo(
    () => [{ key: "__org_sub__", entries: items.map((item, flatIndex) => ({ item, flatIndex })) }],
    [items],
  );

  const activePrefixes = useMemo(() => {
    const set = new Set<string>([subfolder.effectivePrefix, ...(subfolder.knownPrefixes ?? [])]);
    return Array.from(set).filter(Boolean);
  }, [subfolder.effectivePrefix, subfolder.knownPrefixes]);

  const fullSubfolderPath = joinDisplayPath(rule.folderPath, subfolder.relativePath);

  const isCancelledRef = useRef(false);
  const commitPrefix = () => {
    if (isCancelledRef.current) {
      isCancelledRef.current = false;
      return;
    }
    const cleaned = prefixDraft.trim();
    if (cleaned === subfolder.effectivePrefix) return;
    onSaveOverride({
      ruleID: rule.id,
      relativePath: subfolder.relativePath,
      customPrefix: cleaned,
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
          <BackButton label={t.studioAllFoldersOption} onClick={onBackToParent} />
          <div className="overview-drilldown-title">
            <strong className="org-subfolder-name">{subfolder.relativePath}</strong>
            <span className="meta-muted">
              {" "}
              · {fill(t.photoCountLabel, { count: items.length })}
            </span>
          </div>
        </div>
        <ActionBar
          actions={[
            {
              id: "reveal",
              title: t.revealInFinder,
              icon: "folder",
              onSelect: () => onRevealPath(fullSubfolderPath),
            },
            {
              id: "copyPath",
              title: t.copyPathAction,
              icon: "doc.on.doc",
              onSelect: () => onCopyPath(fullSubfolderPath),
            },
          ]}
          t={t}
        />
        <FinderViewSwitcher value={viewMode} onChange={onChangeViewMode} t={t} />
      </div>

      {/* Compact single-row naming strip */}
      <div className="grouped-tray org-naming-strip">
        <div className="org-naming-left">
          <label className="org-naming-field">
            <span className="inspector-label">{t.prefixLabel}</span>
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
                  isCancelledRef.current = true;
                  setPrefixDraft(subfolder.effectivePrefix);
                  e.currentTarget.blur();
                }
              }}
            />
          </label>
          <div className="org-naming-preview">
            <span className="inspector-label">{t.nextFileLabel}</span>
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
              {fill(t.numberPhotosAction, { count: unnumberedCount })}
            </button>
          )}
          {hasMultipleSeries && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onOpenSeriesOrganizer(rule, subfolder)}
            >
              {t.organizeSeriesAction}
            </button>
          )}
          <label className="toolbar-switch-group">
            <span className="toolbar-switch-label">
              {subfolder.isPaused ? t.subfolderPausedLabel : t.subfolderActiveLabel}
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
        <div className="studio-empty">{t.loadingLabel}</div>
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
              label: numbered ? t.photoNumberedLabel : t.photoUnnumberedLabel,
              tone: numbered ? "numbered" : "unnumbered",
            };
          }}
          onQuickLook={onQuickLook}
        />
      ) : (
        <VirtualizedPhotoGrid
          scopeKey={`${rule.id}::${subfolder.relativePath}`}
          sections={gridSections}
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
                    {numbered ? t.photoNumberedLabel : t.photoUnnumberedLabel}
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
