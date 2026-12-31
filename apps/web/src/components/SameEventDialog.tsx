import { useMemo, useState, type ReactNode } from "react";
import type { SameEvent } from "../hooks/useSameEvents";
import { useSharedPlaces } from "../hooks/useSharedPlaces";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { UILanguage } from "../types/domain";
import { eventName, placeDetail, sharedDate, type SharedDetail } from "../utils/sharedDetails";
import { Dialog } from "./Dialog";
import { PhotoPicker } from "./review/PhotoPicker";

export interface EventChoice {
  filePaths: string[];
  /** `null` when the person wants no album. */
  albumName: string | null;
  details: SharedDetail[];
  /** The photos that the person leaves without the place of the event. */
  withoutPlace: string[];
}

/** More places than this do not help to choose. */
const MAX_PLACES = 5;

interface SameEventDialogProps {
  event: SameEvent;
  /** What the photos have in common, in words. */
  reasons: string;
  busy: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onConfirm: (choice: EventChoice) => void;
  onRefuse: () => void;
  onClose: () => void;
}

/** Shows the photos of one event, to remove the wrong ones and to choose what they share. */
export function SameEventDialog({
  event,
  reasons,
  busy,
  language,
  t,
  onConfirm,
  onRefuse,
  onClose,
}: SameEventDialogProps) {
  const [leftOut, setLeftOut] = useState<Set<string>>(new Set());
  const { isConfirmed } = event;
  const [wantsAlbum, setWantsAlbum] = useState(!isConfirmed);
  const [wantsDate, setWantsDate] = useState(true);
  /** The place that the person clicked, or `null` for none of them. */
  const [clickedPlace, setClickedPlace] = useState<string | null | undefined>(undefined);
  const [typedName, setTypedName] = useState<string | null>(null);

  const { photos } = event;
  const chosen = useMemo(
    () => photos.filter(({ filePath }) => !leftOut.has(filePath)),
    [leftOut, photos],
  );
  // Each photo that is taken out can change what the others share.
  const answers = useSharedPlaces(
    useMemo(() => [chosen.map(({ filePath }) => filePath)], [chosen]),
  );
  const isReading = answers === null;
  const place = answers?.[0] ?? null;
  // In a confirmed event, the person may have left some photos without a place on purpose.
  const waiting = isConfirmed ? new Set(event.place?.missing) : null;
  const missing = (place?.missing ?? []).filter((path) => !waiting || waiting.has(path));
  const places =
    place && missing.length > 0
      ? place.choices.slice(0, MAX_PLACES).map((choice) => placeDetail(choice, missing))
      : [];
  const proposedPlace = place?.isSure ? places[0]?.label : undefined;
  const wantedPlace = clickedPlace === undefined ? proposedPlace : clickedPlace;
  const givenPlace = places.find(({ label }) => label === wantedPlace) ?? null;

  const date = isConfirmed ? null : sharedDate(chosen, language);
  const name = typedName ?? eventName(chosen, date, place);
  const details = [wantsDate ? date : null, givenPlace].filter(
    (detail): detail is SharedDetail => detail !== null && detail.filePaths.length > 0,
  );
  const isUseful = wantsAlbum ? name.trim().length > 0 : details.length > 0;
  const canConfirm = !isReading && chosen.length > 1 && isUseful;
  const withoutPlace = () => {
    const given = new Set(givenPlace?.filePaths);
    return [...(waiting ?? missing)].filter((path) => !given.has(path));
  };

  const toggle = (filePath: string) =>
    setLeftOut((current) => {
      const next = new Set(current);
      if (!next.delete(filePath)) next.add(filePath);
      return next;
    });

  const option = (isChecked: boolean, onChange: (isChecked: boolean) => void, label: ReactNode) => (
    <label className="checkbox-label">
      <input
        type="checkbox"
        checked={isChecked}
        disabled={busy}
        onChange={({ target }) => onChange(target.checked)}
      />
      <span>{label}</span>
    </label>
  );
  const placeOption = (label: string, value: string | null) => (
    <label key={label} className="checkbox-label">
      <input
        type="radio"
        name="event-place"
        checked={(givenPlace?.label ?? null) === value}
        disabled={busy}
        onChange={() => setClickedPlace(value)}
      />
      <span>{label}</span>
    </label>
  );

  const title = isConfirmed ? t.sameEventCompleteTitle : t.sameEventTitle;
  return (
    <Dialog
      title={title}
      className="alert-dialog same-event-dialog"
      testID="same-event-dialog"
      busy={busy}
      onClose={onClose}
    >
      <h2 className="alert-title">{title}</h2>
      <p className="muted-note">
        {reasons && `${reasons}. `}
        {isConfirmed ? t.sameEventCompleteHint : t.sameEventHint}
      </p>
      <PhotoPicker
        label={t.sameEventPhotosLabel}
        photos={event.photos}
        leftOut={leftOut}
        disabled={busy}
        onToggle={toggle}
      />
      <div className="same-event-options">
        {!isConfirmed && option(wantsAlbum, setWantsAlbum, t.sameEventAlbumOption)}
        {wantsAlbum && (
          <input
            type="text"
            className="input-field"
            aria-label={t.albumNameLabel}
            placeholder={t.albumNameLabel}
            value={name}
            disabled={busy}
            onChange={({ target }) => setTypedName(target.value)}
          />
        )}
        {date &&
          date.filePaths.length > 0 &&
          option(
            wantsDate,
            setWantsDate,
            fill(t.sameEventDateOption, { value: date.label, count: date.filePaths.length }),
          )}
        {place?.isSure &&
          places.length === 1 &&
          option(
            givenPlace !== null,
            (isChecked) => setClickedPlace(isChecked ? places[0].label : null),
            fill(t.sameEventPlaceOption, { value: places[0].label, count: missing.length }),
          )}
        {place && places.length > 1 && (
          <fieldset className="same-event-places" data-testid="same-event-places">
            <legend>{fill(t.sameEventPlaceChoices, { count: missing.length })}</legend>
            {!place.isSure && <span className="muted-note">{t.sameEventPlacesDiffer}</span>}
            {places.map(({ label }, number) =>
              placeOption(
                fill(t.sameEventPlaceChoice, {
                  value: label,
                  count: place.choices[number].photoCount,
                }),
                label,
              ),
            )}
            {placeOption(t.sameEventNoPlace, null)}
          </fieldset>
        )}
      </div>
      <div className="alert-buttons same-event-buttons">
        <button type="button" className="btn btn-quiet" disabled={busy} onClick={onRefuse}>
          {t.sameEventRefuse}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={busy || !canConfirm}
          onClick={() =>
            onConfirm({
              filePaths: chosen.map(({ filePath }) => filePath),
              albumName: wantsAlbum ? name.trim() : null,
              details,
              withoutPlace: withoutPlace(),
            })
          }
        >
          {isConfirmed
            ? t.sameEventCompleteConfirm
            : fill(t.sameEventConfirm, { count: chosen.length })}
        </button>
      </div>
    </Dialog>
  );
}
