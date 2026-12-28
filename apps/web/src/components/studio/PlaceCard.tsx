import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import type { PhotoSuggestions } from "../../hooks/usePhotoSuggestions";
import { usePlaceSearch } from "../../hooks/usePlaceSearch";
import type { TranslationCatalog } from "../../i18n/types";
import type { UILanguage } from "../../types/domain";
import type { PlaceSuggestion } from "../../utils/placeSearch";
import { SfIcon } from "../SfIcons";
import { SuggestionRow } from "./SuggestionRow";

interface PlaceCardProps {
  draft: PhotoDraft;
  suggestions: PhotoSuggestions;
  /** No selected photo has a place. */
  isMissing: boolean;
  language: UILanguage;
  t: TranslationCatalog;
}

/** Where: a place of the list, or any text. */
export function PlaceCard({ draft, suggestions, isMissing, language, t }: PlaceCardProps) {
  const { place, setPlace } = draft;
  const { chosen, query } = place;
  const search = usePlaceSearch({ query: chosen ? "" : query, language });
  const { neighborPlace, neighborPlaceText } = suggestions.neighbor;
  const source = ({ source }: PlaceSuggestion) =>
    source === "local" ? t.studioSourceLocal : t.studioSourceOsm;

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
              {chosen.sublocation ? `${chosen.sublocation}, ${chosen.city}` : chosen.label}
            </span>
            <span className="form-row-hint">
              {source(chosen)} · {chosen.latitude.toFixed(4)}, {chosen.longitude.toFixed(4)}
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
                  <span className="studio-place-source">{source(found)}</span>
                </button>
              ))}
              {search.isSearching && (
                <div className="studio-place-loading">{t.studioPlaceSearchingOsm}</div>
              )}
            </div>
          )}
        </div>
      )}

      {!chosen && !query.trim() && isMissing && neighborPlaceText && (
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
