import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../types/domain";
import { formatExistingExifDate } from "../utils/dateParser";
import { buildThumbUrl } from "../utils/thumbUrl";
import { SfIcon } from "./SfIcons";

interface PhotoLoupeModalProps {
  items: MediaMetadataDTO[];
  activeIndex: number;
  language: UILanguage;
  t: TranslationCatalog;
  onChangeIndex: (nextIndex: number) => void;
  onRotatePhoto: (filePath: string, degreesClockwise: number) => void;
  onOpenFaceTagModal: (photo: MediaMetadataDTO) => void;
  onNativeQuickLook: (filePath: string) => void;
  onClose: () => void;
}

export function PhotoLoupeModal({
  items,
  activeIndex,
  language,
  t,
  onChangeIndex,
  onRotatePhoto,
  onOpenFaceTagModal,
  onNativeQuickLook,
  onClose,
}: PhotoLoupeModalProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showFaces, setShowFaces] = useState(true);
  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);

  const photo = items[activeIndex] ?? null;

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [activeIndex, photo?.modifiedAtUnixMs]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft" && activeIndex > 0) {
        e.preventDefault();
        onChangeIndex(activeIndex - 1);
      } else if (e.key === "ArrowRight" && activeIndex < items.length - 1) {
        e.preventDefault();
        onChangeIndex(activeIndex + 1);
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(2))));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom((z) => {
          const next = Math.max(1, Number((z - 0.5).toFixed(2)));
          if (next === 1) setPan({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === "0") {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [activeIndex, items.length, onChangeIndex, onClose]);

  if (!photo) return null;

  const highResUrl = buildThumbUrl(photo.filePath, 1024, { mtime: photo.modifiedAtUnixMs });
  const dateLabel = formatExistingExifDate(photo.captureDateRaw, language);
  const placeParts = [photo.sublocation, photo.city, photo.country].filter(Boolean);
  const peopleList = Array.from(
    new Set(
      [
        ...(photo.people ?? []),
        ...(photo.faceRegions ?? []).map((f) => f.name.trim()).filter(Boolean),
      ].filter(Boolean),
    ),
  );
  const faceRegions = photo.faceRegions ?? [];

  const modal = (
    <div
      className="loupe-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={photo.filename}
      data-no-window-drag="true"
      onClick={onClose}
    >
      <div className="loupe-shell" onClick={(e) => e.stopPropagation()}>
        {/* Top Loupe Bar */}
        <header className="loupe-topbar">
          <div className="loupe-title-group">
            <strong className="loupe-filename">{photo.filename}</strong>
            <span className="meta-muted">
              {activeIndex + 1} / {items.length}
              {photo.pixelWidth && photo.pixelHeight
                ? ` · ${photo.pixelWidth} × ${photo.pixelHeight} px`
                : ""}
            </span>
          </div>

          <div className="loupe-controls">
            <div className="segmented">
              {[1, 1.75, 2.5].map((level) => (
                <button
                  key={level}
                  type="button"
                  className={`segment-btn ${zoom === level ? "is-active" : ""}`}
                  onClick={() => {
                    setZoom(level);
                    if (level === 1) setPan({ x: 0, y: 0 });
                  }}
                >
                  {level}×
                </button>
              ))}
            </div>

            {photo.mediaKind === "photo" && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary studio-compact-btn"
                  title={t.rotateLeftTooltip}
                  onClick={() => onRotatePhoto(photo.filePath, 270)}
                >
                  ↺ 90°
                </button>
                <button
                  type="button"
                  className="btn btn-secondary studio-compact-btn"
                  title={t.rotateRightTooltip}
                  onClick={() => onRotatePhoto(photo.filePath, 90)}
                >
                  ↻ 90°
                </button>
                {faceRegions.length > 0 && (
                  <button
                    type="button"
                    className={`btn studio-compact-btn ${showFaces ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setShowFaces((v) => !v)}
                  >
                    {t.loupeShowFacesToggle} ({faceRegions.length})
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary studio-compact-btn"
                  onClick={() => {
                    onClose();
                    onOpenFaceTagModal(photo);
                  }}
                >
                  <SfIcon name="person.crop.circle" size={14} />
                  <span>{t.studioTagFacesButton}</span>
                </button>
              </>
            )}

            <button
              type="button"
              className="btn btn-quiet studio-compact-btn"
              onClick={() => onNativeQuickLook(photo.filePath)}
            >
              {t.quickLookAction}
            </button>
            <button type="button" className="btn btn-quiet" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </header>

        {/* Center Zoomable Stage */}
        <div
          className={`loupe-stage ${zoom > 1 ? "is-zoomed" : ""}`}
          onDoubleClick={() => {
            if (zoom > 1) {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            } else {
              setZoom(2);
            }
          }}
          onMouseDown={(e) => {
            if (zoom <= 1) return;
            e.preventDefault();
            dragStartRef.current = {
              x: e.clientX,
              y: e.clientY,
              origX: pan.x,
              origY: pan.y,
            };
          }}
          onMouseMove={(e) => {
            if (!dragStartRef.current) return;
            setPan({
              x: dragStartRef.current.origX + (e.clientX - dragStartRef.current.x),
              y: dragStartRef.current.origY + (e.clientY - dragStartRef.current.y),
            });
          }}
          onMouseUp={() => {
            dragStartRef.current = null;
          }}
          onMouseLeave={() => {
            dragStartRef.current = null;
          }}
        >
          {activeIndex > 0 && (
            <button
              type="button"
              className="loupe-nav-btn is-prev"
              onClick={(e) => {
                e.stopPropagation();
                onChangeIndex(activeIndex - 1);
              }}
              aria-label="Previous photo"
            >
              ‹
            </button>
          )}

          <div
            className="loupe-canvas"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            <div className="loupe-image-frame">
              <img
                src={highResUrl}
                alt={photo.filename}
                className="loupe-image"
                draggable={false}
              />
              {showFaces &&
                zoom === 1 &&
                faceRegions.map((f) => (
                  <div
                    key={f.id}
                    className="loupe-face-box"
                    style={{
                      left: `${(f.x - f.width / 2) * 100}%`,
                      top: `${(f.y - f.height / 2) * 100}%`,
                      width: `${f.width * 100}%`,
                      height: `${f.height * 100}%`,
                    }}
                  >
                    {f.name.trim() && <span className="loupe-face-tag">{f.name}</span>}
                  </div>
                ))}
            </div>
          </div>

          {activeIndex < items.length - 1 && (
            <button
              type="button"
              className="loupe-nav-btn is-next"
              onClick={(e) => {
                e.stopPropagation();
                onChangeIndex(activeIndex + 1);
              }}
              aria-label="Next photo"
            >
              ›
            </button>
          )}
        </div>

        {/* Bottom Metadata HUD */}
        <footer className="loupe-footer">
          <span className="loupe-meta-chip">
            <SfIcon name="calendar" size={13} />
            <span>{dateLabel ?? t.studioNoDateBadge}</span>
          </span>
          {placeParts.length > 0 && (
            <span className="loupe-meta-chip">
              <SfIcon name="mappin.and.ellipse" size={13} />
              <span>{placeParts.join(", ")}</span>
            </span>
          )}
          {peopleList.length > 0 && (
            <span className="loupe-meta-chip">
              <SfIcon name="person.crop.circle" size={13} />
              <span>{peopleList.join(", ")}</span>
            </span>
          )}
          {photo.caption && <span className="loupe-story-text">« {photo.caption} »</span>}
        </footer>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
