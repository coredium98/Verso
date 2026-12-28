import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import { MAX_STARS } from "../utils/rating";
import { SfIcon } from "./SfIcons";

interface StarRatingProps {
  /** 0 without stars. */
  rating: number;
  disabled?: boolean;
  t: TranslationCatalog;
  onRate: (rating: number) => void;
}

/** Five stars. A click on the last one that is lit removes them all. */
export function StarRating({ rating, disabled = false, t, onRate }: StarRatingProps) {
  const isFavorite = rating === MAX_STARS;
  return (
    <div className="star-rating" role="group" aria-label={t.ratingLabel}>
      <button
        type="button"
        className={`star-btn is-heart ${isFavorite ? "is-lit" : ""}`}
        aria-pressed={isFavorite}
        aria-label={t.favoriteLabel}
        title={t.favoriteHint}
        disabled={disabled}
        onClick={() => onRate(isFavorite ? 0 : MAX_STARS)}
      >
        <SfIcon name="heart.fill" size={15} />
      </button>
      {Array.from({ length: MAX_STARS }, (_, index) => index + 1).map((stars) => (
        <button
          key={stars}
          type="button"
          className={`star-btn ${stars <= rating ? "is-lit" : ""}`}
          aria-pressed={stars === rating}
          aria-label={fill(t.ratingStarsLabel, { count: stars })}
          title={fill(t.ratingStarsLabel, { count: stars })}
          disabled={disabled}
          onClick={() => onRate(stars === rating ? 0 : stars)}
        >
          <SfIcon name="star.fill" size={14} />
        </button>
      ))}
    </div>
  );
}
