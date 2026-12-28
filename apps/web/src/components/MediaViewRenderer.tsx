import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef, useState } from "react";
import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../types/domain";
import { formatExistingExifDate } from "../utils/dateParser";
import { buildThumbUrl } from "../utils/thumbUrl";
import type { FinderViewMode } from "./FinderViewSwitcher";
import { SfIcon } from "./SfIcons";

export interface MediaBadgeInfo {
  label: string;
  tone: "numbered" | "unnumbered" | "neutral";
}

interface MediaViewRendererProps {
  viewMode: Exclude<FinderViewMode, "icons">;
  items: MediaMetadataDTO[];
  rootFolderName: string;
  currentSubfolderPath?: string | null;
  selectedPaths?: Set<string>;
  language: UILanguage;
  t: TranslationCatalog;
  getBadge?: (item: MediaMetadataDTO) => MediaBadgeInfo | null;
  onItemClick?: (index: number, filePath: string, event: React.MouseEvent) => void;
  /** The keyboard moved to another photo in the gallery. */
  onNavigate?: (filePath: string) => void;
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

function DirectoryPathStrip({
  rootFolderName,
  subPath,
}: {
  rootFolderName: string;
  subPath?: string | null;
}) {
  const segments = (subPath ?? "").split(/[/\\]/).filter(Boolean);
  return (
    <div className="finder-dir-strip" title={[rootFolderName, ...segments].join(" / ")}>
      <span className="finder-dir-crumb">
        <SfIcon name="folder" size={12} />
        <span>{rootFolderName}</span>
      </span>
      {segments.map((seg, idx) => (
        <span key={`${seg}-${idx}`} className="finder-dir-crumb">
          <SfIcon name="chevron.right" size={10} />
          <span className={idx === segments.length - 1 ? "is-leaf" : ""}>{seg}</span>
        </span>
      ))}
    </div>
  );
}

export function MediaViewRenderer({
  viewMode,
  items,
  rootFolderName,
  currentSubfolderPath,
  selectedPaths,
  language,
  t,
  getBadge,
  onItemClick,
  onNavigate,
  onQuickLook,
}: MediaViewRendererProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const colScrollRef = useRef<HTMLDivElement | null>(null);
  const stripScrollRef = useRef<HTMLDivElement | null>(null);

  // Snap scroll position and active preview back to top/first item when switching subfolders
  useEffect(() => {
    setActiveIndex(0);
    if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
    if (colScrollRef.current) colScrollRef.current.scrollTop = 0;
    if (stripScrollRef.current) stripScrollRef.current.scrollLeft = 0;
  }, [rootFolderName, currentSubfolderPath]);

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

  useEffect(() => {
    if (viewMode !== "gallery" || items.length <= 1) return;
    const goTo = (index: number) => {
      setActiveIndex(index);
      onNavigate?.(items[index].filePath);
    };
    const handleKeys = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goTo(Math.min(items.length - 1, activeIndex + 1));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goTo(Math.max(0, activeIndex - 1));
      }
    };
    window.addEventListener("keydown", handleKeys);
    return () => window.removeEventListener("keydown", handleKeys);
  }, [activeIndex, items, onNavigate, viewMode]);

  const listVirtualizer = useVirtualizer({
    count: viewMode === "list" ? items.length : 0,
    getScrollElement: () => listScrollRef.current,
    estimateSize: () => 40,
    initialRect: { width: 960, height: 640 },
    overscan: 6,
  });

  const colVirtualizer = useVirtualizer({
    count: viewMode === "columns" ? items.length : 0,
    getScrollElement: () => colScrollRef.current,
    estimateSize: () => 34,
    initialRect: { width: 320, height: 640 },
    overscan: 8,
  });

  const stripVirtualizer = useVirtualizer({
    horizontal: true,
    count: viewMode === "gallery" ? items.length : 0,
    getScrollElement: () => stripScrollRef.current,
    estimateSize: () => 76,
    initialRect: { width: 960, height: 96 },
    overscan: 5,
  });

  // Keep active gallery thumb scrolled into view
  useEffect(() => {
    if (viewMode === "gallery" && items.length > 0) {
      stripVirtualizer.scrollToIndex(activeIndex, { align: "auto" });
    }
  }, [viewMode, activeIndex, items.length, stripVirtualizer]);

  const activeItem = items[activeIndex] ?? items[0] ?? null;
  const activeDirectorySubPath = activeItem?.relativeFolder || currentSubfolderPath || null;

  // 1. VIRTUALIZED LIST VIEW
  if (viewMode === "list") {
    return (
      <div className="finder-list-view" role="table" aria-label={t.viewModeList}>
        <DirectoryPathStrip rootFolderName={rootFolderName} subPath={activeDirectorySubPath} />
        <div className="finder-list-header" role="row">
          <span role="columnheader">{t.viewColName}</span>
          <span role="columnheader">{t.viewColDate}</span>
          <span role="columnheader" className="col-optional-md">
            {t.viewColPlace}
          </span>
          <span role="columnheader" className="col-optional-lg">
            {t.viewColPeople}
          </span>
          <span role="columnheader" className="is-right">
            {t.viewColSize}
          </span>
        </div>
        <div ref={listScrollRef} className="finder-list-body">
          <div
            className="virtual-list-inner"
            style={{ height: `${listVirtualizer.getTotalSize()}px` }}
          >
            {listVirtualizer.getVirtualItems().map((vRow) => {
              const idx = vRow.index;
              const item = items[idx];
              if (!item) return null;
              const isSelected = selectedPaths
                ? selectedPaths.has(item.filePath)
                : idx === activeIndex;
              const dateText = formatExistingExifDate(item.captureDateRaw, language);
              const placeText = formatPlaceShort(item);
              const peopleText = formatPeopleShort(item);
              const badge = getBadge ? getBadge(item) : null;
              const thumbUrl = buildThumbUrl(item.filePath, 40, { mtime: item.modifiedAtUnixMs });

              return (
                <button
                  key={item.filePath}
                  type="button"
                  role="row"
                  className={`finder-list-row ${idx % 2 === 1 ? "is-even" : ""} ${
                    isSelected ? "is-selected" : ""
                  }`}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${vRow.size}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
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
                    {item.isCloudEvicted && (
                      <span className="cloud-pill-inline">{t.cloudOnlyBadge}</span>
                    )}
                    {badge && (
                      <span className={`finder-list-badge is-${badge.tone}`}>{badge.label}</span>
                    )}
                  </span>
                  <span className={`finder-list-cell ${dateText ? "" : "is-muted"}`}>
                    {dateText ?? "-"}
                  </span>
                  <span
                    className={`finder-list-cell col-optional-md ${placeText ? "" : "is-muted"}`}
                  >
                    {placeText ?? "-"}
                  </span>
                  <span
                    className={`finder-list-cell col-optional-lg ${peopleText ? "" : "is-muted"}`}
                  >
                    {peopleText ?? "-"}
                  </span>
                  <span className="finder-list-cell is-right is-muted">
                    {formatBytesCompact(item.fileSizeBytes)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 2. VIRTUALIZED COLUMNS VIEW
  if (viewMode === "columns") {
    return (
      <div className="finder-columns-shell">
        <DirectoryPathStrip rootFolderName={rootFolderName} subPath={activeDirectorySubPath} />
        <div className="finder-columns-view has-2-cols">
          <div ref={colScrollRef} className="finder-col-pane">
            <div
              className="virtual-list-inner"
              style={{ height: `${colVirtualizer.getTotalSize()}px` }}
            >
              {colVirtualizer.getVirtualItems().map((vRow) => {
                const flatIndex = vRow.index;
                const item = items[flatIndex];
                if (!item) return null;
                const isSelected = selectedPaths
                  ? selectedPaths.has(item.filePath)
                  : flatIndex === activeIndex;
                const thumbUrl = buildThumbUrl(item.filePath, 36, { mtime: item.modifiedAtUnixMs });
                const badge = getBadge ? getBadge(item) : null;
                return (
                  <button
                    key={item.filePath}
                    type="button"
                    className={`finder-col-row ${isSelected ? "is-selected" : ""}`}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                    }}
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
                    {item.isCloudEvicted ? (
                      <span className="cloud-pill-inline">{t.cloudOnlyBadge}</span>
                    ) : (
                      badge && (
                        <span className={`finder-list-badge is-${badge.tone}`}>{badge.label}</span>
                      )
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="finder-col-preview">
            {activeItem && (
              <>
                <div
                  className="finder-col-preview-stage"
                  onDoubleClick={() => onQuickLook(activeItem.filePath)}
                >
                  <img
                    src={buildThumbUrl(activeItem.filePath, 600, {
                      mtime: activeItem.modifiedAtUnixMs,
                    })}
                    alt={activeItem.filename}
                    className="finder-col-preview-img"
                  />
                </div>
                <div className="finder-col-preview-meta">
                  <strong className="finder-col-preview-name">
                    {activeItem.filename}{" "}
                    {activeItem.isCloudEvicted && (
                      <span className="cloud-pill-inline">{t.cloudOnlyBadge}</span>
                    )}
                  </strong>
                  <span className="meta-muted">
                    {activeItem.pixelWidth && activeItem.pixelHeight
                      ? `${activeItem.pixelWidth} × ${activeItem.pixelHeight} px · `
                      : ""}
                    {formatBytesCompact(activeItem.fileSizeBytes)}
                  </span>
                  <div className="finder-col-preview-rows">
                    <div>
                      <span className="meta-muted">{t.viewColDate}: </span>
                      <span>
                        {formatExistingExifDate(activeItem.captureDateRaw, language) ?? "-"}
                      </span>
                    </div>
                    <div>
                      <span className="meta-muted">{t.viewColPlace}: </span>
                      <span>{formatPlaceShort(activeItem) ?? "-"}</span>
                    </div>
                    <div>
                      <span className="meta-muted">{t.viewColPeople}: </span>
                      <span>{formatPeopleShort(activeItem) ?? "-"}</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 3. VIRTUALIZED GALLERY VIEW
  return (
    <div className="finder-gallery-view">
      {activeItem && (
        <div className="finder-gallery-stage">
          <DirectoryPathStrip rootFolderName={rootFolderName} subPath={activeDirectorySubPath} />
          <div
            className="finder-gallery-hero"
            onClick={(e) => onItemClick?.(activeIndex, activeItem.filePath, e)}
            onDoubleClick={() => onQuickLook(activeItem.filePath)}
          >
            <img
              src={buildThumbUrl(activeItem.filePath, 800, {
                mtime: activeItem.modifiedAtUnixMs,
              })}
              alt={activeItem.filename}
              className="finder-gallery-img"
            />
          </div>
          <div className="finder-gallery-caption">
            <div className="finder-gallery-caption-main">
              <strong>{activeItem.filename}</strong>
              {activeItem.isCloudEvicted && (
                <span className="cloud-pill-inline">{t.cloudOnlyBadge}</span>
              )}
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

      <div
        ref={stripScrollRef}
        className="finder-gallery-strip"
        role="listbox"
        aria-label={t.viewModeGallery}
      >
        <div
          className="virtual-strip-inner"
          style={{ width: `${stripVirtualizer.getTotalSize()}px` }}
        >
          {stripVirtualizer.getVirtualItems().map((vCol) => {
            const idx = vCol.index;
            const item = items[idx];
            if (!item) return null;
            const isSelected = selectedPaths
              ? selectedPaths.has(item.filePath)
              : idx === activeIndex;
            const isHero = idx === activeIndex;
            const thumbUrl = buildThumbUrl(item.filePath, 96, { mtime: item.modifiedAtUnixMs });
            return (
              <button
                key={item.filePath}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`finder-gallery-thumb-btn ${isHero ? "is-hero" : ""} ${
                  isSelected ? "is-selected" : ""
                }`}
                style={{
                  position: "absolute",
                  top: "6px",
                  left: 0,
                  transform: `translateX(${vCol.start}px)`,
                }}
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
    </div>
  );
}
