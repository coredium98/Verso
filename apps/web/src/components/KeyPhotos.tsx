import { useState } from "react";
import { versoBridge } from "../bridge/client";
import { useAction } from "../hooks/useAction";
import { useEventAnswers, type EventAnswersOptions } from "../hooks/useEventAnswers";
import type { KeyPhotosFound } from "../hooks/useKeyPhotos";
import { useReadDate } from "../hooks/useReadDate";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { ApplyMetadataBatchResultDTO, UILanguage } from "../types/domain";
import { describeClues } from "../utils/eventClues";
import { pathsOf, type KeyPhoto, type SameEvent } from "../utils/folderTodo";
import { buildPatch, NO_PLACE } from "../utils/photoDraft";
import { buildThumbUrl } from "../utils/thumbUrl";
import { SameEventDialog } from "./SameEventDialog";
import { DateField } from "./studio/DateField";
import { PlaceField } from "./studio/PlaceField";

const PHOTO_SIZE = 420;
const THUMB_SIZE = 72;

interface KeyPhotosProps {
  found: KeyPhotosFound;
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onEdited: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onError: (message: string) => void;
  dismiss: (keys: string[]) => Promise<void>;
  refresh: () => Promise<void>;
}

/** The same event in a new list. The core names it after its first photo, which can change. */
function findAgain({ groupID, photos }: SameEvent, keys: KeyPhoto[]): KeyPhoto | undefined {
  const known = new Set(pathsOf(photos));
  return (
    keys.find(({ event }) => event.groupID === groupID) ??
    keys.find(({ event }) => pathsOf(event.photos).some((path) => known.has(path)))
  );
}

/** One photo at a time: when, where? Its event opens after the answer. Then comes the next photo. */
export function KeyPhotos({ found: { photos, check }, ...form }: KeyPhotosProps) {
  /** The event on screen. It stays there, with what is typed, when the list is read again. */
  const [open, setOpen] = useState<{ formID: string; event: SameEvent } | null>(null);
  const again = open && findAgain(open.event, photos);
  const shown = again ?? photos[0];
  if (!shown) return null;
  const { event } = shown;
  const formID = again && open ? open.formID : event.groupID;
  if (event !== open?.event) setOpen({ formID, event });
  return (
    <div data-testid="key-photos">
      <KeyPhotoForm key={formID} shown={shown} {...form} onSaved={check} />
    </div>
  );
}

/**
 * The event of the photo that was just dated or located. Nothing is written in its other photos
 * before the person agrees.
 */
export function KeyPhotoEvent({
  found: { checked, pass },
  ...actions
}: EventAnswersOptions & { found: KeyPhotosFound }) {
  const { isBusy, confirm, refuse } = useEventAnswers(actions);
  if (!checked) return null;
  const { event } = checked;
  return (
    <SameEventDialog
      event={event}
      reasons={describeClues(event.clues, actions.t)}
      busy={isBusy}
      t={actions.t}
      onConfirm={(choice) => void confirm(event, choice, pass)}
      onRefuse={() => void refuse(event, pass)}
      onClose={pass}
    />
  );
}

interface KeyPhotoFormProps extends Omit<KeyPhotosProps, "found"> {
  shown: KeyPhoto;
  /** With what is still missing after the answer. */
  onSaved: (answered: KeyPhoto) => void;
}

function KeyPhotoForm({
  shown,
  language,
  t,
  onQuickLook,
  onEdited,
  onError,
  dismiss,
  refresh,
  onSaved,
}: KeyPhotoFormProps) {
  const { filePath, event, missesDate, missesPlace } = shown;
  const [chosenPath, setChosenPath] = useState(filePath);
  const [date, setDate] = useState("");
  const [place, setPlace] = useState(NO_PLACE);
  const wantedDate = missesDate ? date : "";
  const typedDate = useReadDate(wantedDate, language);
  const { running, run } = useAction(onError);
  const isSaving = running !== null;

  const { photos } = event;
  const photo = photos.find((item) => item.filePath === chosenPath) ?? photos[0];
  if (!photo) return null;

  const patch = buildPatch({
    date: wantedDate,
    place: missesPlace ? place : NO_PLACE,
    people: "",
    caption: "",
  });
  const isUnclear = wantedDate.trim().length > 0 && typedDate === null;
  const canSave = patch !== null && !isUnclear && !isSaving;

  const save = () =>
    run("save", async () => {
      if (!patch) return;
      const edit = { filePaths: [photo.filePath], patch, undoGroupID: crypto.randomUUID() };
      const result = await versoBridge.invoke("applyMetadataBatch", edit);
      onEdited(result, t.keyPhotoSaved);
      if (result.updatedCount === 0) return;
      // The list must know the answer before the event opens: its question is then another one.
      await refresh();
      onSaved({
        ...shown,
        missesDate: missesDate && wantedDate.trim() === "",
        missesPlace: missesPlace && place === NO_PLACE,
      });
    });
  /** Nobody can say when or where: this event is never asked about again. */
  const giveUp = () => run("giveUp", () => dismiss([`key_photo:${filePath}`]));

  const reason =
    missesDate && missesPlace
      ? t.keyPhotoBothReason
      : missesDate
        ? t.keyPhotoDateReason
        : t.keyPhotoPlaceReason;

  return (
    <form
      className="key-photo"
      onSubmit={(submitted) => {
        submitted.preventDefault();
        if (canSave) void save();
      }}
    >
      <div className="key-photo-pictures">
        <button
          type="button"
          className="key-photo-shown"
          aria-label={photo.filename}
          title={photo.filename}
          onClick={() => onQuickLook(photo.filePath)}
        >
          <img
            src={buildThumbUrl(photo.filePath, PHOTO_SIZE, { mtime: photo.modifiedAtUnixMs })}
            alt=""
          />
        </button>
        <div className="key-photo-strip" role="group" aria-label={t.keyPhotoOthers}>
          {photos.map((other) => (
            <button
              key={other.filePath}
              type="button"
              aria-pressed={other === photo}
              aria-label={other.filename}
              title={other.filename}
              disabled={isSaving}
              onClick={() => setChosenPath(other.filePath)}
            >
              <img
                src={buildThumbUrl(other.filePath, THUMB_SIZE, { mtime: other.modifiedAtUnixMs })}
                alt=""
                loading="lazy"
              />
            </button>
          ))}
        </div>
        <span className="form-row-hint">{t.keyPhotoOthersHint}</span>
      </div>
      <div className="key-photo-questions">
        <strong>{fill(reason, { count: photos.length - 1 })}</strong>
        {event.clues.length > 0 && (
          <span className="form-row-hint">{describeClues(event.clues, t)}</span>
        )}
        {missesDate && (
          <div className="key-photo-question">
            <span>{t.studioWhenHeading}</span>
            <DateField date={date} typedDate={typedDate} onChange={setDate} t={t} />
          </div>
        )}
        {missesPlace && (
          <div className="key-photo-question">
            <span>{t.studioWhereHeading}</span>
            <PlaceField place={place} onChange={setPlace} language={language} t={t} />
          </div>
        )}
        <div className="key-photo-actions">
          <button
            type="button"
            className="btn btn-quiet"
            disabled={isSaving}
            onClick={() => void giveUp()}
          >
            {t.keyPhotoUnknown}
          </button>
          <button type="submit" className="btn btn-primary" disabled={!canSave}>
            {t.keyPhotoSave}
          </button>
        </div>
      </div>
    </form>
  );
}
