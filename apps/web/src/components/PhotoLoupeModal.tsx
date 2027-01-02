import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLatest } from "../hooks/useLatest";
import { useSavesAlone } from "../hooks/useSavesAlone";
import { useStoredPhotoDraft } from "../hooks/useStoredPhotoDraft";
import { isTyping, useWindowKeyDown } from "../hooks/useWindowKeyDown";
import { useZoomPan } from "../hooks/useZoomPan";
import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO, MediaMetadataPatchDTO, UILanguage } from "../types/domain";
import { isLocalPhoto } from "../utils/photoFields";
import { photoTools } from "../utils/photoTools";
import { starsForKey, type StarsChange } from "../utils/rating";
import { ActionBar, type BarAction } from "./ActionBar";
import { LoupeFooter } from "./loupe/LoupeFooter";
import { LoupeInspector } from "./loupe/LoupeInspector";
import { LoupeStage } from "./loupe/LoupeStage";

const SLIDE_SECONDS = 4;

interface PhotoLoupeModalProps {
  items: MediaMetadataDTO[];
  activeIndex: number;
  language: UILanguage;
  t: TranslationCatalog;
  defaultInspectorOpen?: boolean;
  onChangeIndex: (nextIndex: number) => void;
  onRotatePhoto: (filePath: string, degreesClockwise: number) => void;
  onRate?: (photo: MediaMetadataDTO, change: StarsChange) => void;
  onTagFaces: (photo: MediaMetadataDTO) => void;
  onCrop: (photo: MediaMetadataDTO) => void;
  onRestore: (photo: MediaMetadataDTO) => void;
  onContextMenu: (photo: MediaMetadataDTO, event: React.MouseEvent) => void;
  /** Resolves to `true` once the photo is saved. */
  onApplyMetadata?: (filePath: string, patch: MediaMetadataPatchDTO) => Promise<boolean>;
  /** Absent without an app that edits photos. */
  editElsewhere?: { label: string; run: (photos: MediaMetadataDTO[]) => void };
  onPlayVideo: (filePath: string) => void;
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
  onTagFaces,
  onCrop,
  onRestore,
  onContextMenu,
  onApplyMetadata,
  editElsewhere,
  onPlayVideo,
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

  const save = async (): Promise<boolean> => {
    if (!filePath || !onApplyMetadata || !draft.patch) return false;
    setIsSaving(true);
    try {
      const isSaved = await onApplyMetadata(filePath, draft.patch);
      if (isSaved) draft.markSaved();
      return isSaved;
    } finally {
      setIsSaving(false);
    }
  };
  const isRefused = useSavesAlone(onApplyMetadata ? draft.patch : null, isSaving, save);
  /** What was typed is saved on the way. */
  const saveThenNext = async () => {
    if (draft.patch && !isSaving && !(await save())) return;
    goNext?.();
  };

  const rate =
    onRate && photo?.mediaKind === "photo"
      ? (change: StarsChange) => onRate(photo, change)
      : undefined;

  /** What a key does, if anything. */
  const actionFor = (event: KeyboardEvent): (() => void) | undefined => {
    const hasModifier = event.ctrlKey;
    if (event.key === "Escape") return isPlaying ? () => setIsPlaying(false) : onClose;
    if (hasModifier && event.key === "Enter" && isInspectorOpen && onApplyMetadata) {
      return () => void saveThenNext();
    }
    if (isTyping(event)) return;
    const stars = photo ? starsForKey(event, [photo]) : null;
    // 0 first shows the whole photo again when it is enlarged.
    const isZoomKey = event.key === "0" && zoomPan.zoom !== 1;
    if (rate && stars && !isZoomKey) return () => rate(stars);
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
  const showsInspector = isInspectorOpen && onApplyMetadata !== undefined && !isPlaying;

  // In the same order as on a Mac.
  const actions: BarAction[] = [];
  if (photo.mediaKind === "photo" && !isPlaying) {
    actions.push(
      ...photoTools(t, {
        onRotate: (degrees) => onRotatePhoto(photo.filePath, degrees),
        onCrop: () => onCrop(photo),
        onTagFaces: () => onTagFaces(photo),
        onRestore: () => onRestore(photo),
      }),
    );
    if (faceCount > 0) {
      actions.push({
        id: "showFaces",
        title: t.loupeShowFacesToggle,
        icon: "eye",
        isOn: showFaces,
        onSelect: () => setShowFaces((isShown) => !isShown),
      });
    }
  }
  if (onTrash && !isPlaying) {
    actions.push({
      id: "trash",
      title: t.trashPhotosAction,
      icon: "trash",
      isDestructive: true,
      onSelect: () => onTrash(photo.filePath),
    });
  }
  if (editElsewhere && photo.mediaKind === "photo" && isLocalPhoto(photo) && !isPlaying) {
    const { label, run } = editElsewhere;
    actions.push({
      id: "editElsewhere",
      label: t.editPhotoAction,
      title: label,
      onSelect: () => run([photo]),
    });
  }
  if (onApplyMetadata && !isPlaying) {
    actions.push({
      id: "details",
      title: t.loupeInspectorToggle,
      icon: "info.circle",
      isOn: isInspectorOpen,
      onSelect: () => setIsInspectorOpen((isOpen) => !isOpen),
    });
  }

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

          <ActionBar actions={actions} t={t} />
          <button
            type="button"
            className="btn btn-quiet"
            onClick={onClose}
            aria-label={t.closeAction}
          >
            ✕
          </button>
        </header>

        <div className="loupe-body">
          <LoupeStage
            photo={photo}
            zoomPan={zoomPan}
            showFaces={showFaces && !isPlaying}
            t={t}
            onPlayVideo={() => onPlayVideo(photo.filePath)}
            onContextMenu={(event) => onContextMenu(photo, event)}
            onPrevious={goPrevious}
            onNext={goNext}
          />
          {showsInspector && (
            <LoupeInspector
              photo={photo}
              draft={draft}
              isRefused={isRefused}
              language={language}
              t={t}
              onNext={goNext && (() => void saveThenNext())}
            />
          )}
        </div>

        <LoupeFooter
          photo={photo}
          language={language}
          t={t}
          zoomPan={zoomPan}
          showsDetails={!showsInspector}
          isPlaying={isPlaying}
          onPlay={items.length > 1 ? setIsPlaying : undefined}
          onRate={rate}
        />
      </div>
    </div>,
    document.body,
  );
}
