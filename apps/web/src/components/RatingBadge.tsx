import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO } from "../types/domain";
import { isFavorite, photoRating } from "../utils/rating";
import { SfIcon } from "./SfIcons";

interface RatingBadgeProps {
  photo: MediaMetadataDTO;
  t: TranslationCatalog;
}

/** A heart for a favorite, or the number of stars. Nothing for a photo without any. */
export function RatingBadge({ photo, t }: RatingBadgeProps) {
  const rating = photoRating(photo);
  if (rating === 0) return null;
  const label = fill(t.ratingStarsLabel, { count: rating });
  return (
    <span className="rating-badge" title={label} aria-label={label}>
      <SfIcon name={isFavorite(photo) ? "heart.fill" : "star.fill"} size={11} />
      {!isFavorite(photo) && rating}
    </span>
  );
}
