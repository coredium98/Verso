import { useState } from "react";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { PersonBirthDTO } from "../../types/domain";

const OLDEST_BIRTH_YEAR = 1800;

interface BirthYearFieldProps {
  person: PersonBirthDTO;
  t: TranslationCatalog;
  onSave: (year: number | null) => Promise<void>;
}

/** The year when a person was born, saved when the field is left. */
export function BirthYearField({ person: { name, birthYear }, t, onSave }: BirthYearFieldProps) {
  const known = birthYear === null ? "" : String(birthYear);
  const [text, setText] = useState(known);

  const save = () => {
    const year = text.trim();
    if (year === known) return;
    if (year === "") return void onSave(null);
    const isPossible =
      Number(year) >= OLDEST_BIRTH_YEAR && Number(year) <= new Date().getFullYear();
    if (/^\d{4}$/.test(year) && isPossible) void onSave(Number(year));
    else setText(known);
  };

  return (
    <label className="birth-year-row">
      <span>{name}</span>
      <input
        type="text"
        inputMode="numeric"
        maxLength={4}
        className="input-field"
        placeholder="1952"
        aria-label={fill(t.birthYearLabel, { name })}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </label>
  );
}
