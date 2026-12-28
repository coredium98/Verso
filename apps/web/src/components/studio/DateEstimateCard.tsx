import { useState } from "react";
import { estimateDismissKey } from "../../hooks/useDateEstimate";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { DateClueDTO, DateEstimateDTO, PersonBirthDTO, UILanguage } from "../../types/domain";
import { formatExistingExifDate } from "../../utils/dateParser";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { SuggestionRow } from "./SuggestionRow";

const MAX_PEOPLE = 4;
const OLDEST_BIRTH_YEAR = 1800;

interface DateEstimateCardProps {
  estimate: DateEstimateDTO;
  language: UILanguage;
  t: TranslationCatalog;
  onAccept: (date: string) => void;
  onDismiss: (keys: string[]) => void;
  onOpen: (filePath: string) => void;
  onBirthYear: (name: string, year: number | null) => Promise<void>;
  onError: (error: unknown) => void;
}

/** The probable years of a photo, and the photos that prove it. The person decides. */
export function DateEstimateCard({
  estimate: { filePath, period, clues, people },
  language,
  t,
  onAccept,
  onDismiss,
  onOpen,
  onBirthYear,
  onError,
}: DateEstimateCardProps) {
  if (!period && people.length === 0) return null;
  const { eventDateISO, bestYear } = period ?? {};
  const circa = fill(t.dateCircaLabel, { year: bestYear ?? 0 });

  return (
    <div className="date-estimate" data-testid="date-estimate">
      {period ? (
        <SuggestionRow
          t={t}
          label={t.estimateLabel}
          acceptLabel={eventDateISO ? t.suggestionVerifyAction : circa}
          acceptTestID="accept-date-estimate-btn"
          onAccept={() => onAccept(eventDateISO ?? circa)}
          onDismiss={() => onDismiss([estimateDismissKey(filePath)])}
        >
          <strong>
            {eventDateISO
              ? fill(t.estimateDay, {
                  date: formatExistingExifDate(eventDateISO, language) ?? eventDateISO,
                })
              : yearsText(period.earliestYear, period.latestYear, t)}
          </strong>
        </SuggestionRow>
      ) : (
        <span className="form-row-hint">{t.estimateUnknown}</span>
      )}

      {clues.length > 0 && (
        <ul className="date-clues">
          {clues.map((clue) => (
            <li key={`${clue.kind}:${clue.names.join()}`} className="date-clue">
              <span>
                {!clue.agrees && <em>{t.clueDisagrees} </em>}
                {clueText(clue, language, t)}
              </span>
              {clue.proofs.length > 0 && (
                <span className="date-clue-proofs">
                  {clue.proofs.map((proof) => (
                    <button
                      key={proof.filePath}
                      type="button"
                      className="date-proof-btn"
                      title={String(proof.year)}
                      aria-label={fill(t.clueProofLabel, { year: proof.year })}
                      onClick={() => onOpen(proof.filePath)}
                    >
                      <img
                        src={buildThumbUrl(proof.filePath, 44, { mtime: proof.modifiedAtUnixMs })}
                        alt=""
                        loading="lazy"
                      />
                      <span>{proof.year}</span>
                    </button>
                  ))}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {people.length > 0 && (
        <details className="birth-years">
          <summary>{t.birthYearsHeading}</summary>
          {people.slice(0, MAX_PEOPLE).map((person) => (
            <BirthYearField
              key={`${person.name}:${person.birthYear ?? ""}`}
              person={person}
              t={t}
              onSave={(year) => onBirthYear(person.name, year).catch(onError)}
            />
          ))}
        </details>
      )}
    </div>
  );
}

interface BirthYearFieldProps {
  person: PersonBirthDTO;
  t: TranslationCatalog;
  onSave: (year: number | null) => Promise<void>;
}

function BirthYearField({ person: { name, birthYear }, t, onSave }: BirthYearFieldProps) {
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

function yearsText(first: number, last: number, t: TranslationCatalog): string {
  return first === last
    ? fill(t.estimateYear, { year: first })
    : fill(t.estimateBetween, { first, last });
}

function clueText(
  { kind, names, firstYear, lastYear, photoCount }: DateClueDTO,
  language: UILanguage,
  t: TranslationCatalog,
): string {
  const text = {
    scene: t.clueScene,
    people: names.length > 1 ? t.cluePeopleTogether : t.cluePerson,
    face: t.clueFace,
    folder: t.clueFolder,
    print: t.cluePrint,
    birth: t.clueBirth,
  }[kind];
  return fill(text, {
    names: new Intl.ListFormat(language).format(names),
    count: photoCount,
    year: firstYear,
    years: yearsText(firstYear, lastYear, t),
  });
}
