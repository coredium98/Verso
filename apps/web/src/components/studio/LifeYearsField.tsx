import { useState } from "react";
import type { SaveLifeYear } from "../../hooks/useDateEstimate";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { BirthProposalDTO, PersonLifeDTO } from "../../types/domain";

const OLDEST_BIRTH_YEAR = 1800;

interface LifeYearsFieldProps {
  person: PersonLifeDTO;
  /** The birth years of the contacts who have this name. */
  births?: BirthProposalDTO["choices"];
  t: TranslationCatalog;
  onSave: SaveLifeYear;
  onError: (error: unknown) => void;
}

/** When a person was born and, if it is known, when this person died. */
export function LifeYearsField({ person, births = [], t, onSave, onError }: LifeYearsFieldProps) {
  const { name, birthYear, deathYear, birthContact } = person;
  const thisYear = new Date().getFullYear();
  const proposed = birthYear === null ? births : [];
  const saveBirth = (year: number | null) => void onSave("setBirthYear", name, year).catch(onError);
  return (
    <>
      <div className="life-years-row">
        <span className="life-years-name">{name}</span>
        <YearField
          key={`birth:${birthYear}`}
          known={birthYear}
          proposed={proposed.length === 1 ? proposed[0].year : null}
          first={OLDEST_BIRTH_YEAR}
          last={deathYear ?? thisYear}
          label={fill(t.birthYearLabel, { name })}
          placeholder={t.birthYearPlaceholder}
          onSave={saveBirth}
        />
        <YearField
          key={`death:${deathYear}`}
          known={deathYear}
          first={birthYear ?? OLDEST_BIRTH_YEAR}
          last={thisYear}
          label={fill(t.deathYearLabel, { name })}
          placeholder={t.deathYearPlaceholder}
          onSave={(year) => void onSave("setDeathYear", name, year).catch(onError)}
        />
      </div>
      {birthContact && (
        <span className="form-row-hint">
          {fill(t.birthFromThisContact, { contact: birthContact })}
        </span>
      )}
      {proposed.map(({ year, contact }) => (
        <div key={year} className="life-years-proposal">
          <span className="form-row-hint">{fill(t.birthFromContact, { contact })}</span>
          <button
            type="button"
            className="btn btn-secondary studio-compact-btn"
            onClick={() => saveBirth(year)}
          >
            {fill(t.birthConfirmOne, { year })}
          </button>
        </div>
      ))}
    </>
  );
}

interface YearFieldProps {
  known: number | null;
  /** Shown in the field, but it only counts once the person confirms it. */
  proposed?: number | null;
  first: number;
  last: number;
  label: string;
  placeholder: string;
  onSave: (year: number | null) => void;
}

/** A year, saved when the field is left. An impossible one is refused. */
function YearField({
  known,
  proposed = null,
  first,
  last,
  label,
  placeholder,
  onSave,
}: YearFieldProps) {
  const before = known === null ? "" : String(known);
  /** What the person typed. A year that is proposed later does not replace it. */
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? (before || String(proposed ?? ""));

  const save = (isConfirmed: boolean) => {
    const year = text.trim();
    if (year === before || (!isConfirmed && year === String(proposed))) return;
    if (year === "") return onSave(null);
    if (/^\d{4}$/.test(year) && Number(year) >= first && Number(year) <= last) {
      return onSave(Number(year));
    }
    setTyped(null);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      maxLength={4}
      className="input-field"
      placeholder={placeholder}
      title={label}
      aria-label={label}
      value={text}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={() => save(false)}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        save(true);
        event.currentTarget.blur();
      }}
    />
  );
}
