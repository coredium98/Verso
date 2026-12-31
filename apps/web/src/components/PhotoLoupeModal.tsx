import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLatest } from "../hooks/useLatest";
import { useStoredPhotoDraft } from "../hooks/useStoredPhotoDraft";
import { isTyping, useWindowKeyDown } from "../hooks/useWindowKeyDown";
import { useZoomPan } from "../hooks/useZoomPan";
import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO, MediaMetadataPatchDTO, UILanguage } from "../types/domain";
import { hasNativeToolbar } from "../utils/platform";
import { ratingForKey } from "../utils/rating";
import { LoupeFooter } from "./loupe/LoupeFooter";
import { LoupeInspector } from "./loupe/LoupeInspector";
import { LoupeStage } from "./loupe/LoupeStage";
import { SfIcon } from "./SfIcons";

const SLIDE_SECONDS = 4;

interface PhotoLoupeModalProps {
  items: MediaMetadataDTO[];
  activeIndex: number;
  language: UILanguage;
  t: TranslationCatalog;
  defaultInspectorOpen?: boolean;
  onChangeIndex: (nextIndex: number) => void;
  onRotatePhoto: (filePath: string, degreesClockwise: number) => void;
  onRate?: (photo: MediaMetadataDTO, rating: number) => void;
  onOpenFaceTagModal: (photo: MediaMetadataDTO) => void;
  /** Resolves to `true` once the photo is saved. */
  onApplyMetadata?: (filePath: string, patch: MediaMetadataPatchDTO) => Promise<boolean>;
  onNativeQuickLook: (filePath: string) => void;
  onTrash?: (filePath: string) => void;
  onClose: () => void;
}

/** A photo in large, with its details beside it. */
export function PhotoLoupeModal({
  items,
  activeIndex,
  language,
  t,
  defaultInspectorOpen = true,
  onChangeIndex,
  onRotatePhoto,
  onRate,
  onOpenFaceTagModal,
  onApplyMetadata,
  onNativeQuickLook,
  onTrash,
  onClose,
}: PhotoLoupeModalProps) {
  const [showFaces, setShowFaces] = useState(true);
  const [isInspectorOpen, setIsInspectorOpen] = useState(
    Boolean(onApplyMetadata) && defaultInspectorOpen,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const photo = items[activeIndex] ?? null;
  const filePath = photo?.filePath;
  const draft = useStoredPhotoDraft(photo, language);
  const zoomPan = useZoomPan();
  const { reset: resetZoom } = zoomPan;
  useEffect(() => resetZoom(), [filePath, resetZoom]);

  const goPrevious = activeIndex > 0 ? () => onChangeIndex(activeIndex - 1) : undefined;
  const goNext = activeIndex < items.length - 1 ? () => onChangeIndex(activeIndex + 1) : undefined;

  // The slideshow starts again after the last photo.
  const showNextRef = useLatest(() => onChangeIndex((activeIndex + 1) % items.length));
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setTimeout(() => showNextRef.current(), SLIDE_SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [activeIndex, isPlaying, showNextRef]);

  const save = async (thenNext: boolean) => {
    if (!filePath || !onApplyMetadata || isSaving) return;
    if (draft.patch) {
      setIsSaving(true);
      try {
        if (!(await onApplyMetadata(filePath, draft.patch))) return;
        draft.markSaved();
      } finally {
        setIsSaving(false);
      }
    }
    if (thenNext) goNext?.();
  };

  const rate =
    onRate && photo?.mediaKind === "photo" ? (rating: number) => onRate(photo, rating) : undefined;

  /** What a key does, if anything. */
  const actionFor = (event: KeyboardEvent): (() => void) | undefined => {
    const hasModifier = event.metaKey || event.ctrlKey;
    if (event.key === "Escape") return isPlaying ? () => setIsPlaying(false) : onClose;
    if (hasModifier && event.key === "Enter" && isInspectorOpen && onApplyMetadata) {
      return () => void save(true);
    }
    if (isTyping(event)) return;
    const rating = photo ? ratingForKey(event, [photo]) : null;
    // 0 first shows the whole photo again when it is enlarged.
    const isZoomKey = rating === 0 && zoomPan.zoom !== 1;
    if (rate && rating !== null && !isZoomKey) return () => rate(rating);
    if (event.key.toLowerCase() === "i" && !hasModifier && onApplyMetadata) {
      return () => setIsInspectorOpen((isOpen) => !isOpen);
    }
    switch (event.key) {
      case "ArrowLeft":
        return goPrevious;
      case "ArrowRight":
        return goNext;
      case "Delete":
        return onTrash && filePath ? () => onTrash(filePath) : undefined;
      case "Backspace":
        return onTrash && filePath && event.metaKey && !hasNativeToolbar()
          ? () => onTrash(filePath)
          : undefined;
      case " ":
        // Space still presses the button that has the focus.
        if (event.target instanceof Element && event.target.closest(".loupe-shell button")) return;
        return isPlaying ? () => setIsPlaying(false) : onClose;
      case "=":
      case "+":
        return zoomPan.zoomIn;
      case "-":
        return zoomPan.zoomOut;
      case "0":
        return resetZoom;
    }
  };
  useWindowKeyDown((event) => {
    const action = actionFor(event);
    if (!action) return;
    event.preventDefault();
    action();
  });

  if (!photo) return null;
  const faceCount = photo.faceRegions?.length ?? 0;

  return createPortal(
    <div
      className="loupe-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={photo.filename}
      data-no-window-drag="true"
      onClick={onClose}
    >
      <div className="loupe-shell" onClick={(e) => e.stopPropagation()}>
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
                  className={`segment-btn ${zoomPan.zoom === level ? "is-active" : ""}`}
                  onClick={() => zoomPan.setZoom(level)}
                >
                  {level}×
                </button>
              ))}
            </div>

            {items.length > 1 && (
              <button
                type="button"
                className={`btn studio-compact-btn ${isPlaying ? "btn-primary" : "btn-secondary"}`}
                aria-pressed={isPlaying}
                onClick={() => setIsPlaying((playing) => !playing)}
              >
                <SfIcon name={isPlaying ? "pause.fill" : "play.fill"} size={12} />
                <span>{t.slideshowAction}</span>
              </button>
            )}

            {photo.mediaKind === "photo" && !isPlaying && (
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
                {faceCount > 0 && (
                  <button
                    type="button"
                    className={`btn studio-compact-btn ${showFaces ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setShowFaces((v) => !v)}
                  >
                    {t.loupeShowFacesToggle} ({faceCount})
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

            {onApplyMetadata && !isPlaying && (
              <button
                type="button"
                data-testid="loupe-inspector-toggle"
                className={`btn studio-compact-btn ${isInspectorOpen ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setIsInspectorOpen((v) => !v)}
              >
                <SfIcon name="info.circle" size={14} />
                <span>{t.loupeInspectorToggle}</span>
              </button>
            )}

            {onTrash && !isPlaying && (
              <button
                type="button"
                className="btn btn-quiet studio-compact-btn"
                title={t.trashPhotosAction}
                aria-label={t.trashPhotosAction}
                onClick={() => onTrash(photo.filePath)}
              >
                <SfIcon name="trash" size={14} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-quiet studio-compact-btn"
              onClick={() => onNativeQuickLook(photo.filePath)}
            >
              {t.quickLookAction}
            </button>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={onClose}
              aria-label={t.closeAction}
            >
              ✕
            </button>
          </div>
        </header>

        <div className="loupe-body">
          <LoupeStage
            photo={photo}
            zoomPan={zoomPan}
            showFaces={showFaces && !isPlaying}
            t={t}
            onPlayVideo={() => onNativeQuickLook(photo.filePath)}
            onPrevious={goPrevious}
            onNext={goNext}
          />
          {isInspectorOpen && onApplyMetadata && !isPlaying && (
            <LoupeInspector
              photo={photo}
              draft={draft}
              isSaving={isSaving}
              isLast={!goNext}
              language={language}
              t={t}
              onSave={(thenNext) => void save(thenNext)}
            />
          )}
        </div>

        <LoupeFooter photo={photo} language={language} t={t} onRate={rate} />
      </div>
    </div>,
    document.body,
  );
}
