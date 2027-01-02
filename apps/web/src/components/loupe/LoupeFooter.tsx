import { MAX_ZOOM, type ZoomPan } from "../../hooks/useZoomPan";
import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../../types/domain";
import { formatExistingExifDate } from "../../utils/photoDate";
import { photoPeople, shortPhotoPlace } from "../../utils/photoFields";
import { photoRating, type StarsChange } from "../../utils/rating";
import { SfIcon } from "../SfIcons";
import { StarRating } from "../StarRating";

interface LoupeFooterProps {
  photo: MediaMetadataDTO;
  language: UILanguage;
  t: TranslationCatalog;
  zoomPan: ZoomPan;
  /** The panel beside the photo does not say them already. */
  showsDetails: boolean;
  isPlaying: boolean;
  /** Absent with one photo. */
  onPlay?: (isPlaying: boolean) => void;
  onRate?: (change: StarsChange) => void;
}

/** The back of the photo in one line, the slideshow and the zoom. */
export function LoupeFooter({
  photo,
  language,
  t,
  zoomPan: { zoom, setZoom },
  showsDetails,
  isPlaying,
  onPlay,
  onRate,
}: LoupeFooterProps) {
  const playTitle = isPlaying ? t.stopSlideshowAction : t.slideshowAction;
  const chips = [
    {
      icon: "calendar" as const,
      text: formatExistingExifDate(photo.captureDateRaw, language) ?? t.studioNoDateBadge,
    },
    { icon: "mappin.and.ellipse" as const, text: shortPhotoPlace(photo) },
    { icon: "person.crop.circle" as const, text: photoPeople(photo).join(", ") },
  ];
  return (
    <footer className="loupe-footer">
      {onRate && photo.mediaKind === "photo" && (
        <StarRating rating={photoRating(photo)} t={t} onRate={onRate} />
      )}
      {showsDetails &&
        chips.map(
          ({ icon, text }) =>
            text && (
              <span key={icon} className="loupe-meta-chip">
                <SfIcon name={icon} size={13} />
                <span>{text}</span>
              </span>
            ),
        )}
      {showsDetails && photo.caption && (
        <span className="loupe-story-text">« {photo.caption} »</span>
      )}
      <div className="loupe-view-tools">
        {onPlay && (
          <button
            type="button"
            className="glass-icon-btn bar-icon-btn"
            title={playTitle}
            aria-label={playTitle}
            onClick={() => onPlay(!isPlaying)}
          >
            <SfIcon name={isPlaying ? "pause.fill" : "play.fill"} size={15} />
          </button>
        )}
        <SfIcon name="photo.on.rectangle" size={12} />
        <input
          type="range"
          className="studio-size-slider"
          aria-label={t.photoZoomLabel}
          title={t.photoZoomLabel}
          min={1}
          max={MAX_ZOOM}
          step={0.05}
          value={zoom}
          disabled={isPlaying}
          onChange={(event) => setZoom(Number(event.target.value))}
        />
        <SfIcon name="photo.on.rectangle" size={18} />
      </div>
    </footer>
  );
}
