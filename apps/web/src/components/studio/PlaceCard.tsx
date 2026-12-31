import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import type { PhotoSuggestions } from "../../hooks/usePhotoSuggestions";
import { usePlaceSearch } from "../../hooks/usePlaceSearch";
import type { TranslationCatalog } from "../../i18n/types";
import type { EventPlaceDTO, UILanguage } from "../../types/domain";
import type { PlaceSuggestion } from "../../utils/placeSearch";
import { placeOfPhoto } from "../../utils/photoDraft";
import { SfIcon } from "../SfIcons";
import { EventPlaceSuggestion } from "./EventPlaceSuggestion";
import { SuggestionRow } from "./SuggestionRow";

interface PlaceCardProps {
  draft: PhotoDraft;
  suggestions: PhotoSuggestions;
  /** `undefined` until it is known. */
  eventPlace: EventPlaceDTO | null | undefined;
  /** No selected photo has a place. */
  isMissing: boolean;
  language: UILanguage;
  t: TranslationCatalog;
}

/** Where: a place of the list, or any text. */
export function PlaceCard({
  draft,
  suggestions,
  eventPlace,
  isMissing,
  language,
  t,
}: PlaceCardProps) {
  const { place, setPlace } = draft;
  const { chosen, query } = place;
  const search = usePlaceSearch({ query: chosen ? "" : query, language });
  const { neighborPlace, neighborPlaceText } = suggestions.neighbor;
  const canSuggest = !chosen && !query.trim() && isMissing;
  const sources: Record<PlaceSuggestion["source"], string> = {
    local: t.studioSourceLocal,
    openstreetmap: t.studioSourceOsm,
    photo: t.studioSourcePhoto,
  };
  const position = ({ latitude, longitude }: PlaceSuggestion) =>
    latitude !== null && longitude !== null
      ? ` · ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
      : "";

  return (
    <div className="grouped-tray studio-card studio-card-places">
      <div className="studio-card-title">
        <SfIcon name="mappin.and.ellipse" size={14} />
        <span>{t.studioWhereHeading}</span>
      </div>

      {chosen ? (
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
            onClick={() => setPlace({ query: "", chosen: null })}
          >
            ✕
          </button>
        </div>
      ) : (
        <div className="studio-place-search">
          <input
            type="search"
            className="input-field"
            style={{ width: "100%" }}
            placeholder={t.studioPlacePlaceholder}
            value={query}
            onChange={(event) => setPlace({ query: event.target.value, chosen: null })}
          />
          {(search.suggestions.length > 0 || search.isSearching) && (
            <div className="studio-place-dropdown">
              {search.suggestions.map((found) => (
                <button
                  key={found.id}
                  type="button"
                  className="studio-place-option"
                  onClick={() => setPlace({ query: found.label, chosen: found })}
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
      )}

      {canSuggest && eventPlace && (
        <EventPlaceSuggestion
          eventPlace={eventPlace}
          t={t}
          onAccept={(place) => {
            const chosen = placeOfPhoto(place);
            setPlace({ query: chosen.label, chosen });
          }}
        />
      )}
      {/* The name of the files only helps when the event says nothing. */}
      {canSuggest && eventPlace === null && neighborPlaceText && (
        <SuggestionRow
          t={t}
          testID="neighbor-place-suggestion"
          label={t.suggestionNeighborSeriesLabel}
          acceptLabel={t.suggestionVerifyAction}
          onAccept={() => setPlace({ query: neighborPlaceText, chosen: neighborPlace })}
        >
          <strong>{neighborPlaceText}</strong>
        </SuggestionRow>
      )}
    </div>
  );
}
