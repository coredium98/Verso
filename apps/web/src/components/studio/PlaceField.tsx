import { usePlaceSearch } from "../../hooks/usePlaceSearch";
import type { TranslationCatalog } from "../../i18n/types";
import type { UILanguage } from "../../types/domain";
import type { DraftPlace } from "../../utils/photoDraft";
import type { PlaceSuggestion } from "../../utils/placeSearch";

interface PlaceFieldProps {
  place: DraftPlace;
  onChange: (place: DraftPlace) => void;
  language: UILanguage;
  t: TranslationCatalog;
}

/** A place of the list, or any text. */
export function PlaceField({ place, onChange, language, t }: PlaceFieldProps) {
  const { chosen, query } = place;
  const search = usePlaceSearch({ query: chosen ? "" : query, language });
  const sources: Record<PlaceSuggestion["source"], string> = {
    local: t.studioSourceLocal,
    openstreetmap: t.studioSourceOsm,
    photo: t.studioSourcePhoto,
  };
  const position = ({ latitude, longitude }: PlaceSuggestion) =>
    latitude !== null && longitude !== null
      ? ` · ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
      : "";

  return chosen ? (
    <div className="studio-selected-place">
      <div className="studio-selected-place-copy">
        <span className="studio-place-main">
          {chosen.sublocation && chosen.city
            ? `${chosen.sublocation}, ${chosen.city}`
            : chosen.label}
        </span>
        <span className="form-row-hint">
          {sources[chosen.source]}
          {position(chosen)}
        </span>
      </div>
      <button
        type="button"
        className="btn btn-quiet"
        onClick={() => onChange({ query: "", chosen: null })}
      >
        ✕
      </button>
    </div>
  ) : (
    <div className="studio-place-search">
      <input
        type="search"
        className="input-field"
        aria-label={t.studioWhereHeading}
        style={{ width: "100%" }}
        placeholder={t.studioPlacePlaceholder}
        value={query}
        onChange={(event) => onChange({ query: event.target.value, chosen: null })}
      />
      {(search.suggestions.length > 0 || search.isSearching) && (
        <div className="studio-place-dropdown">
          {search.suggestions.map((found) => (
            <button
              key={found.id}
              type="button"
              className="studio-place-option"
              onClick={() => onChange({ query: found.label, chosen: found })}
            >
              <span className="studio-place-option-label" title={found.label}>
                {found.sublocation ? (
                  <>
                    <strong>{found.sublocation}</strong> · {found.city}
                    {found.country ? `, ${found.country}` : ""}
                  </>
                ) : (
                  found.label
                )}
              </span>
              <span className="studio-place-source">{sources[found.source]}</span>
            </button>
          ))}
          {search.isSearching && (
            <div className="studio-place-loading">{t.studioPlaceSearchingOsm}</div>
          )}
        </div>
      )}
    </div>
  );
}
