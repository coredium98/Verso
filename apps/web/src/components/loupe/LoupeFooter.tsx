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
  onRate?: (change: StarsChange) => void;
}

/** The back of the photo, in one line. */
export function LoupeFooter({ photo, language, t, onRate }: LoupeFooterProps) {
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
      {chips.map(
        ({ icon, text }) =>
          text && (
            <span key={icon} className="loupe-meta-chip">
              <SfIcon name={icon} size={13} />
              <span>{text}</span>
            </span>
          ),
      )}
      {photo.caption && <span className="loupe-story-text">« {photo.caption} »</span>}
    </footer>
  );
}
