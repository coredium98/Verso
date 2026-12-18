import { useEffect, useMemo, useState } from "react";
import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../types/domain";
import { formatExistingExifDate } from "../utils/dateParser";
import type { FinderViewMode } from "./FinderViewSwitcher";
import { SfIcon } from "./SfIcons";

export interface MediaBadgeInfo {
  label: string;
  tone: "numbered" | "unnumbered" | "neutral";
}

interface MediaViewRendererProps {
  viewMode: Exclude<FinderViewMode, "icons">;
  items: MediaMetadataDTO[];
  selectedPaths?: Set<string>;
  language: UILanguage;
  t: TranslationCatalog;
  getBadge?: (item: MediaMetadataDTO) => MediaBadgeInfo | null;
  onItemClick?: (index: number, filePath: string, event: React.MouseEvent) => void;
  onQuickLook: (filePath: string) => void;
}

function formatPlaceShort(item: MediaMetadataDTO): string | null {
  const parts = [item.sublocation, item.city, item.country].filter((v): v is string =>
    Boolean(v && v.trim().length > 0),
  );
  return parts.length > 0 ? parts.join(", ") : null;
}

function formatPeopleShort(item: MediaMetadataDTO): string | null {
  const names = new Set<string>();
  for (const p of item.people ?? []) {
    if (p.trim()) names.add(p.trim());
  }
  for (const f of item.faceRegions ?? []) {
    if (f.name.trim()) names.add(f.name.trim());
  }
  return names.size > 0 ? Array.from(names).join(", ") : null;
}

function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MediaViewRenderer({
  viewMode,
  items,
  selectedPaths,
  language,
  t,
  getBadge,
  onItemClick,
  onQuickLook,
}: MediaViewRendererProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedFolderKey, setSelectedFolderKey] = useState<string | null>(null);

  // Sync activeIndex when selection changes or items list shrinks
  useEffect(() => {
    if (items.length === 0) {
      setActiveIndex(0);
      return;
    }
    if (selectedPaths && selectedPaths.size > 0) {
      const idx = items.findIndex((i) => selectedPaths.has(i.filePath));
      if (idx >= 0) {
        setActiveIndex(idx);
        return;
      }
    }
    setActiveIndex((prev) => Math.min(prev, items.length - 1));
  }, [items, selectedPaths]);

  // Arrow key navigation in Gallery view
  useEffect(() => {
    if (viewMode !== "gallery" || items.length <= 1) return;
    const handleKeys = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setActiveIndex((prev) => Math.min(items.length - 1, prev + 1));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setActiveIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener("keydown", handleKeys);
    return () => window.removeEventListener("keydown", handleKeys);
  }, [viewMode, items.length]);

  const folderGroups = useMemo(() => {
    const map = new Map<string, Array<{ item: MediaMetadataDTO; flatIndex: number }>>();
    items.forEach((item, flatIndex) => {
      const key = item.relativeFolder?.trim() || "";
      let list = map.get(key);
      if (!list) {
        list = [];
        map.set(key, list);
      }
      list.push({ item, flatIndex });
    });
    return Array.from(map.entries()).map(([folder, entries]) => ({ folder, entries }));
  }, [items]);

  const activeFolderGroup = useMemo(() => {
    if (folderGroups.length === 0) return null;
    if (selectedFolderKey !== null) {
      const found = folderGroups.find((g) => g.folder === selectedFolderKey);
      if (found) return found;
    }
    return folderGroups[0];
  }, [folderGroups, selectedFolderKey]);

  const activeItem = items[activeIndex] ?? items[0] ?? null;

  // 1. LIST VIEW (Finder List)
  if (viewMode === "list") {
    return (
      <div className="finder-list-view" role="table" aria-label={t.viewModeList}>
        <div className="finder-list-header" role="row">
          <span role="columnheader">{t.viewColName}</span>
          <span role="columnheader">{t.viewColDate}</span>
          <span role="columnheader">{t.viewColPlace}</span>
          <span role="columnheader">{t.viewColPeople}</span>
          <span role="columnheader" className="is-right">
            {t.viewColSize}
          </span>
        </div>
        <div className="finder-list-body">
          {items.map((item, idx) => {
            const isSelected = selectedPaths
              ? selectedPaths.has(item.filePath)
              : idx === activeIndex;
            const dateText = formatExistingExifDate(item.captureDateRaw, language);
            const placeText = formatPlaceShort(item);
            const peopleText = formatPeopleShort(item);
            const badge = getBadge ? getBadge(item) : null;
            const thumbUrl = `verso://thumb?path=${encodeURIComponent(item.filePath)}&size=96`;

            return (
              <button
                key={item.filePath}
                type="button"
                role="row"
                className={`finder-list-row ${isSelected ? "is-selected" : ""}`}
                onClick={(e) => {
                  setActiveIndex(idx);
                  onItemClick?.(idx, item.filePath, e);
                }}
                onDoubleClick={() => onQuickLook(item.filePath)}
              >
                <span className="finder-list-name-cell">
                  <img src={thumbUrl} alt="" className="finder-list-thumb" loading="lazy" />
                  <span className="finder-list-filename" title={item.filename}>
                    {item.filename}
                  </span>
                  {badge && (
                    <span className={`finder-list-badge is-${badge.tone}`}>{badge.label}</span>
                  )}
                </span>
                <span className={`finder-list-cell ${dateText ? "" : "is-muted"}`}>
                  {dateText ?? "—"}
                </span>
                <span className={`finder-list-cell ${placeText ? "" : "is-muted"}`}>
                  {placeText ?? "—"}
                </span>
                <span className={`finder-list-cell ${peopleText ? "" : "is-muted"}`}>
                  {peopleText ?? "—"}
                </span>
                <span className="finder-list-cell is-right is-muted">
                  {formatBytesCompact(item.fileSizeBytes)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // 2. COLUMNS VIEW (Finder Miller Columns)
  if (viewMode === "columns") {
    const showFolderCol = folderGroups.length > 1;
    const colEntries = showFolderCol
      ? (activeFolderGroup?.entries ?? [])
      : items.map((item, flatIndex) => ({ item, flatIndex }));
    const previewItem =
      colEntries.find((e) => e.flatIndex === activeIndex)?.item ??
      colEntries[0]?.item ??
      activeItem;

    return (
      <div className={`finder-columns-view ${showFolderCol ? "has-3-cols" : "has-2-cols"}`}>
        {showFolderCol && (
          <div className="finder-col-pane">
            {folderGroups.map((group) => {
              const isCurrent = activeFolderGroup?.folder === group.folder;
              const label = group.folder || (language === "en" ? "Root folder" : "Dossier racine");
              return (
                <button
                  key={group.folder || "__root__"}
                  type="button"
                  className={`finder-col-row ${isCurrent ? "is-selected" : ""}`}
                  onClick={() => {
                    setSelectedFolderKey(group.folder);
                    if (group.entries[0]) {
                      setActiveIndex(group.entries[0].flatIndex);
                    }
                  }}
                >
                  <span className="finder-col-row-left">
                    <SfIcon name="folder" size={14} />
                    <span className="finder-col-row-label">{label}</span>
                  </span>
                  <span className="finder-col-row-meta">
                    <span>{group.entries.length}</span>
                    <SfIcon name="chevron.right" size={11} />
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="finder-col-pane">
          {colEntries.map(({ item, flatIndex }) => {
            const isSelected = selectedPaths
              ? selectedPaths.has(item.filePath)
              : flatIndex === activeIndex;
            const thumbUrl = `verso://thumb?path=${encodeURIComponent(item.filePath)}&size=80`;
            return (
              <button
                key={item.filePath}
                type="button"
                className={`finder-col-row ${isSelected ? "is-selected" : ""}`}
                onClick={(e) => {
                  setActiveIndex(flatIndex);
                  onItemClick?.(flatIndex, item.filePath, e);
                }}
                onDoubleClick={() => onQuickLook(item.filePath)}
              >
                <span className="finder-col-row-left">
                  <img src={thumbUrl} alt="" className="finder-col-thumb" loading="lazy" />
                  <span className="finder-col-row-label" title={item.filename}>
                    {item.filename}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="finder-col-preview">
          {previewItem && (
            <>
              <div
                className="finder-col-preview-stage"
                onDoubleClick={() => onQuickLook(previewItem.filePath)}
              >
                <img
                  src={`verso://thumb?path=${encodeURIComponent(previewItem.filePath)}&size=900`}
                  alt={previewItem.filename}
                  className="finder-col-preview-img"
                />
              </div>
              <div className="finder-col-preview-meta">
                <strong className="finder-col-preview-name">{previewItem.filename}</strong>
                <span className="meta-muted">
                  {previewItem.pixelWidth && previewItem.pixelHeight
                    ? `${previewItem.pixelWidth} × ${previewItem.pixelHeight} px · `
                    : ""}
                  {formatBytesCompact(previewItem.fileSizeBytes)}
                </span>
                <div className="finder-col-preview-rows">
                  <div>
                    <span className="meta-muted">{t.viewColDate}: </span>
                    <span>
                      {formatExistingExifDate(previewItem.captureDateRaw, language) ?? "—"}
                    </span>
                  </div>
                  <div>
                    <span className="meta-muted">{t.viewColPlace}: </span>
                    <span>{formatPlaceShort(previewItem) ?? "—"}</span>
                  </div>
                  <div>
                    <span className="meta-muted">{t.viewColPeople}: </span>
                    <span>{formatPeopleShort(previewItem) ?? "—"}</span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // 3. GALLERY VIEW (Finder Gallery: large hero preview + bottom filmstrip)
  return (
    <div className="finder-gallery-view">
      {activeItem && (
        <div className="finder-gallery-stage">
          <div
            className="finder-gallery-hero"
            onDoubleClick={() => onQuickLook(activeItem.filePath)}
          >
            <img
              src={`verso://thumb?path=${encodeURIComponent(activeItem.filePath)}&size=1200`}
              alt={activeItem.filename}
              className="finder-gallery-img"
            />
          </div>
          <div className="finder-gallery-caption">
            <div className="finder-gallery-caption-main">
              <strong>{activeItem.filename}</strong>
              <span className="meta-muted">
                {formatExistingExifDate(activeItem.captureDateRaw, language) ?? t.studioNoDateBadge}
                {formatPlaceShort(activeItem) ? ` · ${formatPlaceShort(activeItem)}` : ""}
              </span>
            </div>
            <span className="meta-muted">
              {activeIndex + 1} / {items.length}
            </span>
          </div>
        </div>
      )}

      <div className="finder-gallery-strip" role="listbox" aria-label={t.viewModeGallery}>
        {items.map((item, idx) => {
          const isSelected = selectedPaths ? selectedPaths.has(item.filePath) : idx === activeIndex;
          const isHero = idx === activeIndex;
          const thumbUrl = `verso://thumb?path=${encodeURIComponent(item.filePath)}&size=220`;
          return (
            <button
              key={item.filePath}
              type="button"
              role="option"
              aria-selected={isSelected}
              className={`finder-gallery-thumb-btn ${isHero ? "is-hero" : ""} ${
                isSelected ? "is-selected" : ""
              }`}
              title={item.filename}
              onClick={(e) => {
                setActiveIndex(idx);
                onItemClick?.(idx, item.filePath, e);
              }}
              onDoubleClick={() => onQuickLook(item.filePath)}
            >
              <img src={thumbUrl} alt={item.filename} loading="lazy" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
