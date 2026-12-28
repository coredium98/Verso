import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO, MediaMetadataPatchDTO, UILanguage } from "../types/domain";
import { formatExistingExifDate, parseNaturalDate } from "../utils/dateParser";
import {
  searchLocalPlaces,
  searchOpenStreetMapPlaces,
  type PlaceSuggestion,
} from "../utils/placeSearch";
import { buildThumbUrl } from "../utils/thumbUrl";
import { formatPrimaryShortcut } from "../utils/platform";
import { SfIcon } from "./SfIcons";

interface PhotoLoupeModalProps {
  items: MediaMetadataDTO[];
  activeIndex: number;
  language: UILanguage;
  t: TranslationCatalog;
  defaultInspectorOpen?: boolean;
  onChangeIndex: (nextIndex: number) => void;
  onRotatePhoto: (filePath: string, degreesClockwise: number) => void;
  onOpenFaceTagModal: (photo: MediaMetadataDTO) => void;
  /** Resolves to `true` once the photo is saved. */
  onApplyMetadata?: (filePath: string, patch: MediaMetadataPatchDTO) => Promise<boolean>;
  onNativeQuickLook: (filePath: string) => void;
  onClose: () => void;
}

interface StoredFields {
  date: string;
  place: string;
  people: string;
  caption: string;
}

/** What the file already says, written the way the form shows it. */
function storedFields(photo: MediaMetadataDTO | null, language: UILanguage): StoredFields {
  if (!photo) return { date: "", place: "", people: "", caption: "" };
  const names = [...(photo.people ?? []), ...(photo.faceRegions ?? []).map((f) => f.name.trim())];
  return {
    date: formatExistingExifDate(photo.captureDateRaw, language) ?? "",
    place: [photo.sublocation, photo.city, photo.state, photo.country]
      .filter((part) => part?.trim())
      .join(", "),
    people: Array.from(new Set(names.filter(Boolean))).join(", "),
    caption: photo.caption ?? "",
  };
}

export function PhotoLoupeModal({
  items,
  activeIndex,
  language,
  t,
  defaultInspectorOpen = true,
  onChangeIndex,
  onRotatePhoto,
  onOpenFaceTagModal,
  onApplyMetadata,
  onNativeQuickLook,
  onClose,
}: PhotoLoupeModalProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showFaces, setShowFaces] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(
    Boolean(onApplyMetadata) && defaultInspectorOpen,
  );
  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);

  // Live side-panel metadata editor state inside Loupe
  const [dateInput, setDateInput] = useState("");
  const [placeQuery, setPlaceQuery] = useState("");
  const [selectedPlace, setSelectedPlace] = useState<PlaceSuggestion | null>(null);
  const [localResults, setLocalResults] = useState<PlaceSuggestion[]>([]);
  const [osmResults, setOsmResults] = useState<PlaceSuggestion[]>([]);
  const [peopleInput, setPeopleInput] = useState("");
  const [captionInput, setCaptionInput] = useState("");
  const [saving, setSaving] = useState(false);

  const photo = items[activeIndex] ?? null;
  const parsedDate = useMemo(() => parseNaturalDate(dateInput, language), [dateInput, language]);

  const stored = useMemo(() => storedFields(photo, language), [photo, language]);
  const syncedRef = useRef<{ filePath: string | null } & StoredFields>({
    filePath: null,
    ...stored,
  });

  // Fill the form for each photo. When the same photo is read again, only the fields that were
  // not touched follow the new values.
  useEffect(() => {
    const synced = syncedRef.current;
    const filePath = photo?.filePath ?? null;
    const samePhoto = synced.filePath === filePath;
    const follow = (field: keyof StoredFields) => (current: string) =>
      samePhoto && current !== synced[field] ? current : stored[field];
    setDateInput(follow("date"));
    setPlaceQuery(follow("place"));
    setPeopleInput(follow("people"));
    setCaptionInput(follow("caption"));
    if (!samePhoto) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setSelectedPlace(null);
      setLocalResults([]);
      setOsmResults([]);
    }
    syncedRef.current = { filePath, ...stored };
  }, [photo?.filePath, stored]);

  // Hybrid offline + OpenStreetMap place suggestions inside Loupe side panel
  useEffect(() => {
    const trimmed = placeQuery.trim();
    if (!inspectorOpen || selectedPlace || trimmed.length < 2) {
      setLocalResults([]);
      setOsmResults([]);
      return;
    }
    if (trimmed === stored.place) {
      setLocalResults([]);
      setOsmResults([]);
      return;
    }

    setLocalResults(searchLocalPlaces(trimmed, 4));
    if (trimmed.length < 3) {
      setOsmResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchOpenStreetMapPlaces(trimmed, language, controller.signal)
        .then((remote) => {
          if (!controller.signal.aborted) setOsmResults(remote);
        })
        .catch(() => {});
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [inspectorOpen, language, placeQuery, selectedPlace, stored.place]);

  const buildLoupePatch = (): MediaMetadataPatchDTO | null => {
    if (!photo) return null;
    const patch: MediaMetadataPatchDTO = {};
    let hasChanges = false;

    if (dateInput.trim() !== stored.date && parsedDate) {
      patch.exifDateString = parsedDate.exifDateString;
      patch.iptcDateString = parsedDate.iptcDateString;
      hasChanges = true;
    }

    const cleanPlace = placeQuery.trim();
    if (selectedPlace) {
      patch.gps = { latitude: selectedPlace.latitude, longitude: selectedPlace.longitude };
      if (selectedPlace.city) patch.city = selectedPlace.city;
      if (selectedPlace.state) patch.state = selectedPlace.state;
      if (selectedPlace.country) patch.country = selectedPlace.country;
      if (selectedPlace.sublocation) patch.sublocation = selectedPlace.sublocation;
      hasChanges = true;
    } else if (cleanPlace.length > 0 && cleanPlace !== stored.place) {
      patch.sublocation = cleanPlace;
      hasChanges = true;
    }

    const cleanPeople = peopleInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (cleanPeople.join(", ") !== stored.people && cleanPeople.length > 0) {
      patch.people = cleanPeople;
      hasChanges = true;
    }

    if (captionInput.trim() !== stored.caption.trim()) {
      patch.caption = captionInput.trim();
      hasChanges = true;
    }

    return hasChanges ? patch : null;
  };

  const handleSaveInline = async (advanceNext: boolean) => {
    if (!photo || !onApplyMetadata || saving) return;
    const patch = buildLoupePatch();
    if (!patch) {
      if (advanceNext && activeIndex < items.length - 1) {
        onChangeIndex(activeIndex + 1);
      }
      return;
    }
    setSaving(true);
    try {
      const saved = await onApplyMetadata(photo.filePath, patch);
      if (saved && advanceNext && activeIndex < items.length - 1) {
        onChangeIndex(activeIndex + 1);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInlineRef = useRef(handleSaveInline);
  handleSaveInlineRef.current = handleSaveInline;

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";

      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && inspectorOpen && onApplyMetadata) {
        e.preventDefault();
        void handleSaveInlineRef.current(true);
        return;
      }

      if (inEditable) return;

      if (e.key.toLowerCase() === "i" && !e.metaKey && !e.ctrlKey && onApplyMetadata) {
        e.preventDefault();
        setInspectorOpen((v) => !v);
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
  }, [activeIndex, inspectorOpen, items.length, onApplyMetadata, onChangeIndex, onClose]);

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
  const mergedPlaceSuggestions = [...localResults, ...osmResults].slice(0, 5);
  const canSave = Boolean(buildLoupePatch()) && !saving;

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

            {onApplyMetadata && (
              <button
                type="button"
                data-testid="loupe-inspector-toggle"
                className={`btn studio-compact-btn ${inspectorOpen ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setInspectorOpen((v) => !v)}
              >
                <SfIcon name="info.circle" size={14} />
                <span>{t.loupeInspectorToggle}</span>
              </button>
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

        {/* Main Body: Zoomable Photo Stage + Optional Live Side Editor */}
        <div className="loupe-body">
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

          {inspectorOpen && onApplyMetadata && (
            <aside className="loupe-inspector-drawer" data-testid="loupe-inspector-panel">
              <div className="loupe-inspector-section">
                <div className="loupe-inspector-heading">{t.studioCurrentHeading}</div>
                <div className="loupe-inspector-meta-list">
                  <div className="studio-current-row">
                    <span className="studio-current-label">{t.studioFieldDate}</span>
                    <span className={`studio-current-val ${dateLabel ? "" : "is-missing"}`}>
                      {dateLabel ?? t.studioValueMissing}
                    </span>
                  </div>
                  <div className="studio-current-row">
                    <span className="studio-current-label">{t.studioFieldPlace}</span>
                    <span
                      className={`studio-current-val ${placeParts.length > 0 ? "" : "is-missing"}`}
                    >
                      {placeParts.length > 0 ? placeParts.join(", ") : t.studioValueMissing}
                    </span>
                  </div>
                  <div className="studio-current-row">
                    <span className="studio-current-label">{t.studioFieldPeople}</span>
                    <span
                      className={`studio-current-val ${peopleList.length > 0 ? "" : "is-missing"}`}
                    >
                      {peopleList.length > 0 ? peopleList.join(", ") : t.studioValueNone}
                    </span>
                  </div>
                  {photo.relativeFolder && (
                    <div className="studio-current-row">
                      <span className="studio-current-label">{t.studioFolderLabel}</span>
                      <span className="studio-current-val">{photo.relativeFolder}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="loupe-inspector-section">
                <label className="loupe-field">
                  <span className="loupe-inspector-heading">{t.studioWhenHeading}</span>
                  <input
                    type="text"
                    className="input-field"
                    data-testid="loupe-date-input"
                    placeholder={t.studioDateInputPlaceholder}
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                  />
                  {parsedDate && <span className="form-row-hint">✓ {parsedDate.displayLabel}</span>}
                </label>

                <label className="loupe-field">
                  <span className="loupe-inspector-heading">{t.studioWhereHeading}</span>
                  <input
                    type="text"
                    className="input-field"
                    data-testid="loupe-place-input"
                    placeholder={t.studioPlacePlaceholder}
                    value={placeQuery}
                    onChange={(e) => {
                      setPlaceQuery(e.target.value);
                      setSelectedPlace(null);
                    }}
                  />
                  {mergedPlaceSuggestions.length > 0 && !selectedPlace && (
                    <div className="studio-place-dropdown">
                      {mergedPlaceSuggestions.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className="studio-place-option"
                          onClick={() => {
                            setSelectedPlace(s);
                            setPlaceQuery(s.label);
                            setLocalResults([]);
                            setOsmResults([]);
                          }}
                        >
                          <span>{s.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </label>

                <label className="loupe-field">
                  <span className="loupe-inspector-heading">{t.studioFieldPeople}</span>
                  <input
                    type="text"
                    className="input-field"
                    data-testid="loupe-people-input"
                    placeholder={t.studioPeoplePlaceholder}
                    value={peopleInput}
                    onChange={(e) => setPeopleInput(e.target.value)}
                  />
                </label>

                <label className="loupe-field">
                  <span className="loupe-inspector-heading">{t.studioFieldStory}</span>
                  <textarea
                    rows={3}
                    className="input-field"
                    data-testid="loupe-story-input"
                    placeholder={t.studioCaptionPlaceholder}
                    value={captionInput}
                    onChange={(e) => setCaptionInput(e.target.value)}
                  />
                </label>
              </div>

              <div className="loupe-inspector-actions">
                <button
                  type="button"
                  className="btn btn-secondary studio-apply-pill-btn"
                  data-testid="loupe-apply-btn"
                  disabled={!canSave}
                  onClick={() => void handleSaveInline(false)}
                >
                  {t.studioApplyButton}
                </button>
                <button
                  type="button"
                  className="btn btn-primary studio-apply-pill-btn"
                  data-testid="loupe-apply-next-btn"
                  disabled={!canSave && activeIndex >= items.length - 1}
                  title={`${t.studioApplyAndNextButton} (${formatPrimaryShortcut("↵")})`}
                  onClick={() => void handleSaveInline(true)}
                >
                  {t.studioApplyAndNextButton}
                </button>
              </div>
            </aside>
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
