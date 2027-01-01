import type { PlaceSearch } from "../../hooks/usePlaceSearch";
import type { TranslationCatalog } from "../../i18n/types";
import type { PlaceSuggestionDTO } from "../../types/domain";

interface PlaceResultsProps {
  search: PlaceSearch;
  t: TranslationCatalog;
  onChoose: (place: PlaceSuggestionDTO) => void;
}

export function placeSource({ source }: PlaceSuggestionDTO, t: TranslationCatalog): string {
  return {
    local: t.studioSourceLocal,
    openstreetmap: t.studioSourceOsm,
    photo: t.studioSourcePhoto,
  }[source];
}

/** The places that were found, and the button that looks for more online. */
export function PlaceResults({ search, t, onChoose }: PlaceResultsProps) {
  const { suggestions, isSearching, hasFailed, isUnknown, searchOnline } = search;
  if (suggestions.length === 0 && !isSearching && !isUnknown && !searchOnline) return null;
  return (
    <div className="studio-place-dropdown">
      {suggestions.map((found) => (
        <button
          key={found.id}
          type="button"
          className="studio-place-option"
          onClick={() => onChoose(found)}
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
          <span className="studio-place-source">{placeSource(found, t)}</span>
        </button>
      ))}
      <div role="status">
        {isSearching && <div className="studio-place-loading">{t.studioPlaceSearchingOsm}</div>}
        {isUnknown && <div className="studio-place-loading">{t.studioPlaceNotFound}</div>}
        {hasFailed && <div className="studio-place-loading">{t.studioPlaceSearchFailed}</div>}
      </div>
      {searchOnline && (
        <button
          type="button"
          className="studio-place-option studio-place-online"
          title={t.studioPlaceSearchOsmNote}
          onClick={searchOnline}
        >
          {t.studioPlaceSearchOsm}
        </button>
      )}
    </div>
  );
}
