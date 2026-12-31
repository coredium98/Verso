import { useState } from "react";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { BirthProposalDTO } from "../types/domain";
import { Dialog } from "./Dialog";
import { Segmented } from "./Segmented";

export interface ConfirmedBirth {
  name: string;
  year: number;
}

interface BirthYearsDialogProps {
  people: BirthProposalDTO[];
  busy: boolean;
  t: TranslationCatalog;
  onConfirm: (births: ConfirmedBirth[]) => void;
  onClose: () => void;
}

/** One line for each person. What is strange or unclear is not chosen. */
export function BirthYearsDialog({ people, busy, t, onConfirm, onClose }: BirthYearsDialogProps) {
  const [years, setYears] = useState<Record<string, number | null>>(() =>
    Object.fromEntries(
      people.map(({ name, choices, photoYear }) => [
        name,
        choices.length === 1 && photoYear === null ? choices[0].year : null,
      ]),
    ),
  );
  const choose = (name: string, year: number | null) =>
    setYears((current) => ({ ...current, [name]: year }));
  const births = people.flatMap(({ name }): ConfirmedBirth[] => {
    const year = years[name] ?? null;
    return year === null ? [] : [{ name, year }];
  });

  return (
    <Dialog
      title={t.birthsHeading}
      className="alert-dialog same-event-dialog"
      testID="birth-years-dialog"
      busy={busy}
      onClose={onClose}
    >
      <h2 className="alert-title">{t.birthsHeading}</h2>
      <p className="muted-note">{t.birthsHint}</p>
      <div className="printed-days">
        {people.map(({ name, choices, photoYear }) => {
          const year = years[name] ?? null;
          const isOnlyOne = choices.length === 1;
          const isAfterPhoto =
            photoYear !== null && choices.some((choice) => choice.year > photoYear);
          return (
            <section key={name} className="printed-day" aria-label={name}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={year !== null}
                  disabled={busy || (!isOnlyOne && year === null)}
                  onChange={({ target }) => choose(name, target.checked ? choices[0].year : null)}
                />
                <span>
                  <strong>{name}</strong>{" "}
                  <span className="meta-muted">
                    {isOnlyOne ? `${choices[0].year} · « ${choices[0].contact} »` : year}
                  </span>
                </span>
              </label>
              {!isOnlyOne && (
                <>
                  <span className="printed-day-doubt">{t.birthsSeveral}</span>
                  <Segmented
                    label={fill(t.birthYearLabel, { name })}
                    value={String(year ?? "")}
                    options={choices.map((choice) => ({
                      value: String(choice.year),
                      label: String(choice.year),
                    }))}
                    onChange={(value) => !busy && choose(name, Number(value))}
                  />
                </>
              )}
              {isAfterPhoto && (
                <span className="printed-day-doubt">
                  {fill(t.birthsOlderPhoto, { year: photoYear })}
                </span>
              )}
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
          disabled={busy || births.length === 0}
          onClick={() => onConfirm(births)}
        >
          {fill(t.birthsConfirm, { count: births.length })}
        </button>
      </div>
    </Dialog>
  );
}
