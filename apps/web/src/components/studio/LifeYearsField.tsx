import { useState } from "react";
import type { SaveLifeYear } from "../../hooks/useDateEstimate";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { PersonLifeDTO } from "../../types/domain";

const OLDEST_BIRTH_YEAR = 1800;

interface LifeYearsFieldProps {
  person: PersonLifeDTO;
  t: TranslationCatalog;
  onSave: SaveLifeYear;
  onError: (error: unknown) => void;
}

/** When a person was born and, if it is known, when this person died. */
export function LifeYearsField({ person, t, onSave, onError }: LifeYearsFieldProps) {
  const { name, birthYear, deathYear } = person;
  const thisYear = new Date().getFullYear();
  return (
    <div className="life-years-row">
      <span className="life-years-name">{name}</span>
      <YearField
        key={`birth:${birthYear}`}
        known={birthYear}
        first={OLDEST_BIRTH_YEAR}
        last={deathYear ?? thisYear}
        label={fill(t.birthYearLabel, { name })}
        placeholder={t.birthYearPlaceholder}
        onSave={(year) => void onSave("setBirthYear", name, year).catch(onError)}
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
  );
}

interface YearFieldProps {
  known: number | null;
  first: number;
  last: number;
  label: string;
  placeholder: string;
  onSave: (year: number | null) => void;
}

/** A year, saved when the field is left. An impossible one is refused. */
function YearField({ known, first, last, label, placeholder, onSave }: YearFieldProps) {
  const before = known === null ? "" : String(known);
  const [text, setText] = useState(before);

  const save = () => {
    const year = text.trim();
    if (year === before) return;
    if (year === "") return onSave(null);
    if (/^\d{4}$/.test(year) && Number(year) >= first && Number(year) <= last) {
      return onSave(Number(year));
    }
    setText(before);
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
      onChange={(event) => setText(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}
