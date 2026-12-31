import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { EventPlaceDTO, PlaceChoiceDTO } from "../../types/domain";
import { photoPlace } from "../../utils/photoFields";
import { SfIcon } from "../SfIcons";
import { SuggestionRow } from "./SuggestionRow";

/** More places than this do not help to choose. */
const MAX_PLACES = 4;

interface EventPlaceSuggestionProps {
  eventPlace: EventPlaceDTO;
  t: TranslationCatalog;
  onAccept: (place: PlaceChoiceDTO) => void;
}

/** The place that the other photos of the same event have. With several, none is preferred. */
export function EventPlaceSuggestion({ eventPlace, t, onAccept }: EventPlaceSuggestionProps) {
  const { isConfirmed, place } = eventPlace;
  const label = isConfirmed ? t.eventPlaceConfirmed : t.eventPlaceGuessed;
  const [first] = place.choices;
  if (place.choices.length === 1) {
    return (
      <SuggestionRow
        t={t}
        testID="event-place-suggestion"
        label={label}
        acceptLabel={t.suggestionVerifyAction}
        onAccept={() => onAccept(first)}
      >
        <strong>{photoPlace(first)}</strong>
      </SuggestionRow>
    );
  }
  return (
    <div className="studio-ai-suggestion" data-testid="event-place-suggestion">
      <div className="studio-ai-suggestion-text">
        <SfIcon name="sparkles" size={13} />
        <span>{place.isSure ? label : t.eventPlacesDiffer}</span>
      </div>
      {place.choices.slice(0, MAX_PLACES).map((choice) => {
        const value = photoPlace(choice);
        return (
          <button
            key={value}
            type="button"
            className="btn btn-secondary studio-compact-btn event-place-choice"
            onClick={() => onAccept(choice)}
          >
            {fill(t.sameEventPlaceChoice, { value: value ?? "", count: choice.photoCount })}
          </button>
        );
      })}
    </div>
  );
}
