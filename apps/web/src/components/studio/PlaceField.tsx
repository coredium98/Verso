import { usePlaceSearch } from "../../hooks/usePlaceSearch";
import type { TranslationCatalog } from "../../i18n/types";
import type { DraftPlaceDTO, PlaceSuggestionDTO, UILanguage } from "../../types/domain";
import { PlaceResults, placeSource } from "./PlaceResults";

interface PlaceFieldProps {
  place: DraftPlaceDTO;
  onChange: (place: DraftPlaceDTO) => void;
  language: UILanguage;
  t: TranslationCatalog;
}

/** A place of the list, or any text. */
export function PlaceField({ place, onChange, language, t }: PlaceFieldProps) {
  const { chosen, query } = place;
  const search = usePlaceSearch(chosen ? "" : query, language);
  const position = ({ latitude, longitude }: PlaceSuggestionDTO) =>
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
          {placeSource(chosen, t)}
          {position(chosen)}
        </span>
      </div>
      <button
        type="button"
        className="btn btn-quiet"
        aria-label={t.removeAnyAction}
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
      <PlaceResults
        search={search}
        t={t}
        onChoose={(found) => onChange({ query: found.label, chosen: found })}
      />
    </div>
  );
}
