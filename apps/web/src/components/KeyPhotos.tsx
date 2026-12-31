import { useState } from "react";
import { versoBridge } from "../bridge/client";
import { useAction } from "../hooks/useAction";
import { useEventAnswers } from "../hooks/useEventAnswers";
import type { RunCommand } from "../hooks/usePhotoFiles";
import type { KeyPhoto, SameEventsFound } from "../hooks/useSameEvents";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { ApplyMetadataBatchResultDTO, UILanguage } from "../types/domain";
import { parseNaturalDate } from "../utils/dateParser";
import { describeClues } from "../utils/eventClues";
import { buildPatch, NO_PLACE } from "../utils/photoDraft";
import { buildThumbUrl } from "../utils/thumbUrl";
import { SameEventDialog } from "./SameEventDialog";
import { DateField } from "./studio/DateField";
import { PlaceField } from "./studio/PlaceField";

const PHOTO_SIZE = 420;
const THUMB_SIZE = 72;

interface KeyPhotosProps {
  found: SameEventsFound;
  language: UILanguage;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onQuickLook: (filePath: string) => void;
  onEdited: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

/**
 * One photo at a time: when, where? Its event opens after the answer, and nothing is written in
 * the other photos before the person agrees. Then comes the next photo.
 */
export function KeyPhotos({
  found,
  language,
  t,
  runCommand,
  onQuickLook,
  onEdited,
  onStatusNotice,
  onError,
}: KeyPhotosProps) {
  const { photos: keys, checked, check, pass, giveUp } = found.key;
  /** The event on screen. It stays there when the list is read again. */
  const [shownID, setShownID] = useState<string | undefined>(keys[0]?.event.groupID);
  const answers = useEventAnswers({ found, t, runCommand, onEdited, onStatusNotice, onError });
  const shown = checked ?? keys.find(({ event }) => event.groupID === shownID) ?? keys[0];
  if (!shown) return null;

  const showNext = () =>
    setShownID(keys.find(({ event }) => event.groupID !== shown.event.groupID)?.event.groupID);
  const goOn = () => {
    pass();
    showNext();
  };

  return (
    <div data-testid="key-photos">
      <KeyPhotoForm
        key={shown.event.groupID}
        shown={shown}
        language={language}
        t={t}
        onQuickLook={onQuickLook}
        onEdited={onEdited}
        onError={onError}
        onSaved={() => check(shown)}
        onUnknown={() => {
          giveUp(shown);
          showNext();
        }}
      />
      {checked && (
        <SameEventDialog
          event={checked.event}
          reasons={describeClues(checked.event.clues, t)}
          busy={answers.isBusy}
          language={language}
          t={t}
          onConfirm={(choice) => void answers.confirm(checked.event, choice, goOn)}
          onRefuse={() => void answers.refuse(checked.event, goOn)}
          onClose={goOn}
        />
      )}
    </div>
  );
}

interface KeyPhotoFormProps {
  shown: KeyPhoto;
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onEdited: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onError: (message: string) => void;
  onSaved: () => void;
  onUnknown: () => void;
}

function KeyPhotoForm({
  shown: { filePath, event, missesDate, missesPlace },
  language,
  t,
  onQuickLook,
  onEdited,
  onError,
  onSaved,
  onUnknown,
}: KeyPhotoFormProps) {
  const [chosenPath, setChosenPath] = useState(filePath);
  const [date, setDate] = useState("");
  const [place, setPlace] = useState(NO_PLACE);
  const { running, run } = useAction(onError);
  const isSaving = running !== null;

  const { photos } = event;
  const photo = photos.find((item) => item.filePath === chosenPath) ?? photos[0];
  if (!photo) return null;

  const parsedDate = missesDate ? parseNaturalDate(date, language) : null;
  // "Around 1965" also goes in the story of the photo, after what is already there.
  const caption = [photo.caption?.trim(), parsedDate?.circaCaption].filter(Boolean).join("\n");
  const patch = buildPatch({
    parsedDate,
    place: missesPlace ? place : NO_PLACE,
    people: "",
    caption: parsedDate?.circaCaption ? caption : "",
  });
  const isUnclear = missesDate && date.trim().length > 0 && !parsedDate;
  const canSave = patch !== null && !isUnclear && !isSaving;

  const save = () =>
    run("save", async () => {
      if (!patch) return;
      const edit = { filePaths: [photo.filePath], patch, undoGroupID: crypto.randomUUID() };
      const result = await versoBridge.invoke("applyMetadataBatch", edit);
      onEdited(result, t.keyPhotoSaved);
      if (result.updatedCount > 0) onSaved();
    });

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
            <DateField date={date} parsedDate={parsedDate} onChange={setDate} t={t} />
          </div>
        )}
        {missesPlace && (
          <div className="key-photo-question">
            <span>{t.studioWhereHeading}</span>
            <PlaceField place={place} onChange={setPlace} language={language} t={t} />
          </div>
        )}
        <div className="key-photo-actions">
          <button type="button" className="btn btn-quiet" disabled={isSaving} onClick={onUnknown}>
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
