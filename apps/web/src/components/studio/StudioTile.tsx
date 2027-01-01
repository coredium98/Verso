import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../../types/domain";
import { formatExistingExifDate } from "../../utils/photoDate";
import { hasPhotoCaption, photoPeople, photoPlace } from "../../utils/photoFields";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { RatingBadge } from "../RatingBadge";
import { SfIcon, type SfIconName } from "../SfIcons";

interface StudioTileProps {
  item: MediaMetadataDTO;
  /** Width of the tile, to ask for a picture that is sharp enough. */
  tileSize: number;
  isSelected: boolean;
  /** Something was typed for this photo and is not saved. */
  hasUnsavedText: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onClick: (event: React.MouseEvent) => void;
  onOpen: () => void;
  onContextMenu: (event: React.MouseEvent) => void;
}

/** A photo of the contact sheet. An icon for each detail that it already has. */
export function StudioTile({
  item,
  tileSize,
  isSelected,
  hasUnsavedText,
  language,
  t,
  onClick,
  onOpen,
  onContextMenu,
}: StudioTileProps) {
  const date = formatExistingExifDate(item.captureDateRaw, language);
  const place = photoPlace(item);
  const details: Array<{ icon: SfIconName; label: string; value: string | null | undefined }> = [
    { icon: "calendar", label: t.studioFieldDate, value: date },
    { icon: "mappin.and.ellipse", label: t.studioFieldPlace, value: place },
    {
      icon: "person.crop.circle",
      label: t.studioFieldPeople,
      value: photoPeople(item).join(", "),
    },
    {
      icon: "text.bubble",
      label: t.studioFieldStory,
      value: hasPhotoCaption(item) ? item.caption : null,
    },
  ];
  const known = details.filter(({ value }) => value);
  return (
    <button
      type="button"
      className={`studio-tile ${isSelected ? "is-selected" : ""}`}
      onClick={onClick}
      onDoubleClick={onOpen}
      onContextMenu={onContextMenu}
    >
      <div className="studio-tile-thumb-wrap">
        <img
          src={buildThumbUrl(item.filePath, tileSize > 200 ? 320 : 180, {
            mtime: item.modifiedAtUnixMs,
          })}
          alt={item.filename}
          width={240}
          height={180}
          loading="lazy"
          decoding="async"
          className="studio-tile-thumb"
        />
        {item.isCloudEvicted && <span className="studio-cloud-badge">{t.cloudOnlyBadge}</span>}
        {item.mediaKind === "video" && (
          <span className="studio-video-badge" title={t.kindVideo}>
            <SfIcon name="play.fill" size={12} />
          </span>
        )}
        {hasUnsavedText && (
          <span
            className="studio-unsaved-badge"
            role="img"
            aria-label={t.unsavedTextLabel}
            title={t.unsavedTextLabel}
          >
            <SfIcon name="pencil" size={12} />
          </span>
        )}
        <RatingBadge photo={item} t={t} />
        <span className={`studio-tile-check ${isSelected ? "is-checked" : ""}`}>
          {isSelected ? "✓" : ""}
        </span>
        {known.length > 0 && (
          <span
            className="studio-tile-details"
            role="img"
            aria-label={known.map(({ label }) => label).join(", ")}
          >
            {known.map(({ icon, label, value }) => (
              <span key={icon} title={`${label}: ${value}`}>
                <SfIcon name={icon} size={11} />
              </span>
            ))}
          </span>
        )}
      </div>
      <div className="studio-tile-meta">
        <span className="studio-tile-name" title={item.filename}>
          {item.filename}
        </span>
        <span
          className={`studio-tile-sub ${date ? "" : "is-missing-text"}`}
          title={[date ?? t.studioNoDateBadge, place].filter(Boolean).join(" · ")}
        >
          {date ?? t.studioNoDateBadge}
          {place ? ` · ${item.sublocation ?? item.city ?? place}` : ""}
        </span>
      </div>
    </button>
  );
}
