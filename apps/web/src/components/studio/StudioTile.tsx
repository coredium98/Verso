import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../../types/domain";
import { formatExistingExifDate } from "../../utils/dateParser";
import { hasPhotoCaption, photoPeople, photoPlace } from "../../utils/photoFields";
import { buildThumbUrl } from "../../utils/thumbUrl";

interface StudioTileProps {
  item: MediaMetadataDTO;
  isSelected: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onClick: (event: React.MouseEvent) => void;
  onOpen: () => void;
}

/** A photo of the contact sheet. The dots say which details it already has. */
export function StudioTile({ item, isSelected, language, t, onClick, onOpen }: StudioTileProps) {
  const date = formatExistingExifDate(item.captureDateRaw, language);
  const place = photoPlace(item);
  const dots = [
    { label: t.studioFieldDate, value: date, missing: t.studioValueMissing },
    { label: t.studioFieldPlace, value: place, missing: t.studioValueMissing },
    {
      label: t.studioFieldPeople,
      value: photoPeople(item).join(", ") || null,
      missing: t.studioValueNone,
    },
    {
      label: t.studioFieldStory,
      value: hasPhotoCaption(item) ? item.caption : null,
      missing: t.studioValueNone,
    },
  ];
  return (
    <button
      type="button"
      className={`studio-tile ${isSelected ? "is-selected" : ""}`}
      onClick={onClick}
      onDoubleClick={onOpen}
    >
      <div className="studio-tile-thumb-wrap">
        <img
          src={buildThumbUrl(item.filePath, 180, { mtime: item.modifiedAtUnixMs })}
          alt={item.filename}
          width={240}
          height={180}
          loading="lazy"
          decoding="async"
          className="studio-tile-thumb"
        />
        {item.isCloudEvicted && <span className="studio-cloud-badge">{t.cloudOnlyBadge}</span>}
        <span className={`studio-tile-check ${isSelected ? "is-checked" : ""}`}>
          {isSelected ? "✓" : ""}
        </span>
        <div className="studio-tile-dots" aria-hidden="true">
          {dots.map(({ label, value, missing }) => (
            <span
              key={label}
              className={`studio-dot ${value ? "is-filled" : "is-missing"}`}
              title={`${label}: ${value ?? missing}`}
            />
          ))}
        </div>
      </div>
      <div className="studio-tile-meta">
        <span className="studio-tile-name" title={item.filename}>
          {item.filename}
        </span>
        <span
          className={`studio-tile-sub ${date ? "" : "is-missing-text"}`}
          title={date ?? t.studioNoDateBadge}
        >
          {date ?? t.studioNoDateBadge}
          {place ? ` · ${item.sublocation ?? item.city ?? place}` : ""}
        </span>
      </div>
    </button>
  );
}
