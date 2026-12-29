import { useState, type ReactNode } from "react";
import type { SameEvent } from "../hooks/useSameEvents";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { UILanguage } from "../types/domain";
import { eventName, sharedDetails, type SharedDetail } from "../utils/sharedDetails";
import { buildThumbUrl } from "../utils/thumbUrl";
import { Dialog } from "./Dialog";
import { SfIcon } from "./SfIcons";

export interface EventChoice {
  filePaths: string[];
  /** `null` when the person wants no album. */
  albumName: string | null;
  details: SharedDetail[];
}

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
  const [wantsAlbum, setWantsAlbum] = useState(true);
  const [wantsDate, setWantsDate] = useState(true);
  const [wantsPlace, setWantsPlace] = useState(true);
  const [typedName, setTypedName] = useState<string | null>(null);

  const chosen = event.photos.filter(({ filePath }) => !leftOut.has(filePath));
  const shared = sharedDetails(chosen, language);
  const name = typedName ?? eventName(chosen, shared);
  const details = [wantsDate && shared.date, wantsPlace && shared.place].filter(
    (detail): detail is SharedDetail => Boolean(detail) && detail !== false,
  );
  const useful = details.filter(({ filePaths }) => filePaths.length > 0);
  const canConfirm = chosen.length > 1 && (wantsAlbum ? name.trim().length > 0 : useful.length > 0);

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
  const detailOption = (
    detail: SharedDetail | null,
    isChecked: boolean,
    onChange: (isChecked: boolean) => void,
    label: string,
  ) =>
    detail &&
    detail.filePaths.length > 0 &&
    option(
      isChecked,
      onChange,
      fill(label, { value: detail.label, count: detail.filePaths.length }),
    );

  return (
    <Dialog
      title={t.sameEventTitle}
      className="alert-dialog same-event-dialog"
      testID="same-event-dialog"
      busy={busy}
      onClose={onClose}
    >
      <h2 className="alert-title">{t.sameEventTitle}</h2>
      <p className="muted-note">
        {reasons && `${reasons}. `}
        {t.sameEventHint}
      </p>
      <div className="same-event-photos" role="group" aria-label={t.sameEventPhotosLabel}>
        {event.photos.map(({ filePath, filename, modifiedAtUnixMs }) => {
          const isChosen = !leftOut.has(filePath);
          return (
            <button
              key={filePath}
              type="button"
              className="same-event-photo"
              aria-pressed={isChosen}
              aria-label={filename}
              title={filename}
              disabled={busy}
              onClick={() => toggle(filePath)}
            >
              <img
                src={buildThumbUrl(filePath, 180, { mtime: modifiedAtUnixMs })}
                alt=""
                loading="lazy"
              />
              {isChosen && <SfIcon name="checkmark" size={18} />}
            </button>
          );
        })}
      </div>
      <div className="same-event-options">
        {option(wantsAlbum, setWantsAlbum, t.sameEventAlbumOption)}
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
        {detailOption(shared.date, wantsDate, setWantsDate, t.sameEventDateOption)}
        {detailOption(shared.place, wantsPlace, setWantsPlace, t.sameEventPlaceOption)}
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
              details: useful,
            })
          }
        >
          {fill(t.sameEventConfirm, { count: chosen.length })}
        </button>
      </div>
    </Dialog>
  );
}
