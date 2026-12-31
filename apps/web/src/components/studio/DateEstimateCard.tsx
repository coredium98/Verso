import { estimateDismissKey, type SaveLifeYear } from "../../hooks/useDateEstimate";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type {
  BirthProposalDTO,
  DateClueDTO,
  DateEstimateDTO,
  SeasonSign,
  UILanguage,
} from "../../types/domain";
import { formatExistingExifDate } from "../../utils/dateParser";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { LifeYearsField } from "./LifeYearsField";
import { SuggestionRow } from "./SuggestionRow";

const MAX_PEOPLE = 4;

interface DateEstimateCardProps {
  estimate: DateEstimateDTO;
  language: UILanguage;
  t: TranslationCatalog;
  onAccept: (date: string) => void;
  onDismiss: (keys: string[]) => void;
  onOpen: (filePath: string) => void;
  /** What the contacts say of people whose birth is unknown. */
  births: BirthProposalDTO[];
  onLifeYear: SaveLifeYear;
  onError: (error: unknown) => void;
}

/** The probable years of a photo, and the photos that prove it. The person decides. */
export function DateEstimateCard({
  estimate: { filePath, period, clues, people, signs },
  language,
  t,
  onAccept,
  onDismiss,
  onOpen,
  births,
  onLifeYear,
  onError,
}: DateEstimateCardProps) {
  if (!period && [people, signs, clues].every(({ length }) => length === 0)) return null;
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

      {clues.length + signs.length > 0 && (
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
                      {proof.isPrinted && <span>{t.clueProofPrinted}</span>}
                    </button>
                  ))}
                </span>
              )}
            </li>
          ))}
          {signs.map((sign) => (
            <li key={sign} className="date-clue">
              {signText(sign, t)}
            </li>
          ))}
        </ul>
      )}

      {people.length > 0 && (
        <details className="life-years">
          <summary>{t.lifeYearsHeading}</summary>
          {people.slice(0, MAX_PEOPLE).map((person) => (
            <LifeYearsField
              key={person.name}
              person={person}
              births={births.find(({ name }) => name === person.name)?.choices}
              t={t}
              onSave={onLifeYear}
              onError={onError}
            />
          ))}
        </details>
      )}
    </div>
  );
}

function yearsText(first: number, last: number, t: TranslationCatalog): string {
  return first === last
    ? fill(t.estimateYear, { year: first })
    : fill(t.estimateBetween, { first, last });
}

function signText(sign: SeasonSign, t: TranslationCatalog): string {
  const texts: Record<SeasonSign, string> = {
    christmas: t.signChristmas,
    halloween: t.signHalloween,
    snow: t.signSnow,
    snowNovemberToApril: t.signSnowNovemberToApril,
    snowMayToOctober: t.signSnowMayToOctober,
  };
  return texts[sign];
}

function clueText(
  { kind, names, firstYear, lastYear, photoCount }: DateClueDTO,
  language: UILanguage,
  t: TranslationCatalog,
): string {
  const text = {
    event: t.clueEvent,
    scene: t.clueScene,
    people: names.length > 1 ? t.cluePeopleTogether : t.cluePerson,
    face: t.clueFace,
    folder: t.clueFolder,
    place: names.length > 0 ? t.cluePlace : t.cluePosition,
    print: t.cluePrint,
    birth: t.clueBirth,
    death: t.clueDeath,
    eventBirth: t.clueEventBirth,
    eventDeath: t.clueEventDeath,
  }[kind];
  return fill(text, {
    names: new Intl.ListFormat(language).format(names),
    count: photoCount,
    year: firstYear,
    years: yearsText(firstYear, lastYear, t),
  });
}
