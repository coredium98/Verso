import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import type { PhotoSuggestions } from "../../hooks/usePhotoSuggestions";
import type { TranslationCatalog } from "../../i18n/types";
import type { EventPlaceDTO, UILanguage } from "../../types/domain";
import { placeOfPhoto } from "../../utils/photoDraft";
import { SfIcon } from "../SfIcons";
import { EventPlaceSuggestion } from "./EventPlaceSuggestion";
import { PlaceField } from "./PlaceField";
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
  const { neighborPlace, neighborPlaceText } = suggestions.neighbor;
  const canSuggest = !chosen && !query.trim() && isMissing;

  return (
    <div className="grouped-tray studio-card studio-card-places">
      <div className="studio-card-title">
        <SfIcon name="mappin.and.ellipse" size={14} />
        <span>{t.studioWhereHeading}</span>
      </div>

      <PlaceField place={place} onChange={setPlace} language={language} t={t} />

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
