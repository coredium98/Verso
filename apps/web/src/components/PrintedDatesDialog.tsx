import { useState } from "react";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { DateDoubtDTO, DayOrder, UILanguage } from "../types/domain";
import { pathsOf, type PrintedDatesFolder, type PrintedDay } from "../utils/folderTodo";
import { formatExistingExifDate } from "../utils/photoDate";
import { Dialog } from "./Dialog";
import { PhotoPicker } from "./review/PhotoPicker";
import { Segmented } from "./Segmented";

export interface DatedPhotos {
  dateISO: string;
  filePaths: string[];
}

interface PrintedDatesDialogProps {
  folder: PrintedDatesFolder;
  folderName: string;
  busy: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onOrder: (order: DayOrder) => void;
  onConfirm: (choice: DatedPhotos[]) => void;
  onClose: () => void;
}

/** For the question about the order, once the answer made every date of the folder clear. */
const EXAMPLE = { printed: ["5 7 94"], datesISO: ["1994-07-05", "1994-05-07"] };

function keyOf({ datesISO }: PrintedDay): string {
  return datesISO.join("/");
}

function doubtText(doubt: DateDoubtDTO, t: TranslationCatalog): string {
  switch (doubt.kind) {
    case "twoReadings":
      return t.printedDateTwoReadings;
    case "alone":
      return t.printedDateAlone;
    case "beforeBirth":
      return fill(t.dateBeforeBirth, { name: doubt.name, year: doubt.year });
    case "afterDeath":
      return fill(t.dateAfterDeath, { name: doubt.name, year: doubt.year });
  }
}

/** The printed dates of a folder, day by day. The strange ones come first and are not chosen. */
export function PrintedDatesDialog({
  folder: { days, order, asksOrder },
  folderName,
  busy,
  language,
  t,
  onOrder,
  onConfirm,
  onClose,
}: PrintedDatesDialogProps) {
  /** What the person checked or unchecked. It stays when the list is read again. */
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const leftOut = new Set(
    days.flatMap(({ doubts, photos }) =>
      pathsOf(photos).filter((path) => !(checked[path] ?? doubts.length === 0)),
    ),
  );
  /** The reading that the person chose for an unclear date. */
  const [readings, setReadings] = useState<Record<string, string>>({});

  const dateOf = (day: PrintedDay): string | null =>
    day.datesISO.length === 1 ? day.datesISO[0] : (readings[keyOf(day)] ?? null);
  const label = (dateISO: string) => formatExistingExifDate(dateISO, language) ?? dateISO;

  const setChosen = (filePaths: string[], isChosen: boolean) =>
    setChecked((current) => ({
      ...current,
      ...Object.fromEntries(filePaths.map((path) => [path, isChosen])),
    }));

  const choice = days.flatMap((day): DatedPhotos[] => {
    const dateISO = dateOf(day);
    const filePaths = pathsOf(day.photos).filter((path) => !leftOut.has(path));
    return dateISO && filePaths.length > 0 ? [{ dateISO, filePaths }] : [];
  });
  const count = choice.reduce((sum, { filePaths }) => sum + filePaths.length, 0);
  const example = days.find(({ datesISO }) => datesISO.length > 1) ?? EXAMPLE;
  const title = fill(t.printedDatesTitle, { folder: folderName });

  return (
    <Dialog
      title={title}
      className="alert-dialog same-event-dialog"
      testID="printed-dates-dialog"
      busy={busy}
      onClose={onClose}
    >
      <h2 className="alert-title">{title}</h2>
      <p className="muted-note">{t.printedDatesHint}</p>
      {asksOrder && (
        <div className="printed-order">
          <span>{fill(t.printedDatesOrderQuestion, { date: example.printed[0] })}</span>
          <Segmented<DayOrder | "">
            label={fill(t.printedDatesOrderQuestion, { date: example.printed[0] })}
            value={order === "dayFirst" || order === "monthFirst" ? order : ""}
            options={[
              { value: "dayFirst", label: label(example.datesISO[0]) },
              { value: "monthFirst", label: label(example.datesISO[1]) },
            ]}
            onChange={(next) => next && !busy && onOrder(next)}
          />
        </div>
      )}
      <div className="printed-days">
        {days.map((day) => {
          const key = keyOf(day);
          const paths = pathsOf(day.photos);
          const dateISO = dateOf(day);
          const chosenCount = paths.filter((path) => !leftOut.has(path)).length;
          const name = dateISO ? label(dateISO) : day.datesISO.map(label).join(t.printedDateOr);
          return (
            <section key={key} className="printed-day" aria-label={name}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={dateISO !== null && chosenCount === paths.length}
                  ref={(input) => {
                    if (input) {
                      input.indeterminate =
                        dateISO !== null && chosenCount > 0 && chosenCount < paths.length;
                    }
                  }}
                  disabled={busy || !dateISO}
                  onChange={({ target }) => setChosen(paths, target.checked)}
                />
                <span>
                  <strong>{name}</strong>{" "}
                  <span className="meta-muted">
                    « {day.printed.join(" », « ")} » ·{" "}
                    {fill(t.photoCountLabel, { count: paths.length })}
                  </span>
                </span>
              </label>
              {day.doubts.map((doubt) => (
                <span key={doubtText(doubt, t)} className="printed-day-doubt">
                  {doubtText(doubt, t)}
                </span>
              ))}
              {day.datesISO.length > 1 && !asksOrder && (
                <Segmented
                  label={t.printedDateTwoReadings}
                  value={dateISO ?? ""}
                  options={day.datesISO.map((value) => ({ value, label: label(value) }))}
                  onChange={(value) => {
                    setReadings((current) => ({ ...current, [key]: value }));
                    setChosen(paths, true);
                  }}
                />
              )}
              <PhotoPicker
                label={name}
                photos={day.photos}
                leftOut={dateISO ? leftOut : new Set(paths)}
                disabled={busy || !dateISO}
                onToggle={(path) => setChosen([path], leftOut.has(path))}
              />
            </section>
          );
        })}
      </div>
      <div className="alert-buttons">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={busy || count === 0}
          onClick={() => onConfirm(choice)}
        >
          {fill(t.printedDatesConfirm, { count })}
        </button>
      </div>
    </Dialog>
  );
}
