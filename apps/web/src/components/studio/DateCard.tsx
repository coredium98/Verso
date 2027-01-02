import type { PhotoDateEstimate } from "../../hooks/useDateEstimate";
import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { DateProblemDTO, PhotoSuggestionsDTO, UILanguage } from "../../types/domain";
import { describeDateSource } from "../../utils/dateSources";
import { formatExistingExifDate } from "../../utils/photoDate";
import { SfIcon } from "../SfIcons";
import { DateEstimateCard } from "./DateEstimateCard";
import { DateField } from "./DateField";
import { LifeYearsField } from "./LifeYearsField";
import { SuggestionRow } from "./SuggestionRow";

interface DateCardProps {
  draft: PhotoDraft;
  suggestions: PhotoSuggestionsDTO;
  dateEstimate: PhotoDateEstimate;
  /** No selected photo has a date. */
  isMissing: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onDismiss: (keys: string[]) => void;
  onOpen: (filePath: string) => void;
  onError: (error: unknown) => void;
}

/** When: any way to write a date, or the calendar. */
export function DateCard({
  draft,
  suggestions,
  dateEstimate: { estimate, births, setLifeYear },
  isMissing,
  language,
  t,
  onDismiss,
  onOpen,
  onError,
}: DateCardProps) {
  const { date, setDate, typedDate } = draft;
  const { dateProblem: problem } = suggestions;
  const isEmpty = date.trim().length === 0;

  return (
    <div className="grouped-tray studio-card">
      <div className="studio-card-title">
        <SfIcon name="calendar" size={14} />
        <span>{t.studioWhenHeading}</span>
      </div>
      {problem && (
        <div role="note">
          <p className="studio-date-invalid">{problemText(problem, t)}</p>
          {"person" in problem && (
            <LifeYearsField
              key={problem.person.name}
              person={problem.person}
              t={t}
              onSave={setLifeYear}
              onError={onError}
            />
          )}
          {suggestions.dateProblemKey && (
            <button
              type="button"
              className="btn btn-secondary studio-compact-btn"
              onClick={() => onDismiss([suggestions.dateProblemKey ?? ""])}
            >
              {t.dateIsRight}
            </button>
          )}
        </div>
      )}
      <DateField date={date} typedDate={typedDate} onChange={setDate} t={t} />

      {isEmpty && isMissing && (
        <DateSuggestion
          suggestions={suggestions}
          language={language}
          t={t}
          onAccept={setDate}
          onDismiss={onDismiss}
        />
      )}
      {isEmpty && isMissing && !hasDateSuggestion(suggestions) && estimate && (
        <DateEstimateCard
          estimate={estimate}
          language={language}
          t={t}
          onAccept={setDate}
          onDismiss={onDismiss}
          onOpen={onOpen}
          births={births}
          onLifeYear={setLifeYear}
          onError={onError}
        />
      )}
    </div>
  );
}

function problemText(problem: DateProblemDTO, t: TranslationCatalog): string {
  switch (problem.kind) {
    case "future":
      return t.dateInFuture;
    case "tooOld":
      return t.dateTooOld;
    case "unreadable":
      return t.dateUnreadable;
    case "beforeBirth":
      return fill(t.dateBeforeBirth, {
        name: problem.person.name,
        year: problem.person.birthYear ?? "",
      });
    case "afterDeath":
      return fill(t.dateAfterDeath, {
        name: problem.person.name,
        year: problem.person.deathYear ?? "",
      });
  }
}

/** These come from the photo itself, its name or its roll: they are more exact than an estimate. */
function hasDateSuggestion({ date, neighborDate }: PhotoSuggestionsDTO): boolean {
  return Boolean(date ?? neighborDate);
}

interface DateSuggestionProps extends Pick<
  DateCardProps,
  "suggestions" | "language" | "t" | "onDismiss"
> {
  onAccept: (date: string) => void;
}

/** The most certain date, or else the one of the photos beside it. */
function DateSuggestion({
  suggestions: { date, neighborDate },
  language,
  t,
  onAccept,
  onDismiss,
}: DateSuggestionProps) {
  if (date?.source === "printed") {
    const { dateText, otherDateText: other, displayLabel, evidence } = date;
    return (
      <SuggestionRow
        t={t}
        testID="ocr-date-suggestion"
        label={other ? t.suggestionUnclearDateLabel : t.suggestionPrintedDateLabel}
        acceptLabel={other ? displayLabel : t.suggestionVerifyAction}
        onAccept={() => onAccept(dateText)}
        other={
          other
            ? {
                label: formatExistingExifDate(other, language) ?? other,
                onAccept: () => onAccept(other),
              }
            : undefined
        }
        onDismiss={() => onDismiss([date.dismissKey])}
      >
        {!other && <strong>{displayLabel} </strong>}
        <span className="meta-muted">(« {evidence} »)</span>
      </SuggestionRow>
    );
  }
  if (date) {
    return (
      <SuggestionRow
        t={t}
        testID="predicted-date-suggestion"
        acceptTestID="verify-predicted-date-btn"
        label={t.suggestionEventDateLabel}
        acceptLabel={t.suggestionVerifyAction}
        onAccept={() => onAccept(date.dateText)}
        onDismiss={() => onDismiss([date.dismissKey])}
      >
        <strong>{date.displayLabel}</strong>{" "}
        <span className="meta-muted">
          ({date.confidence}% · {describeDateSource(date, t)})
        </span>
      </SuggestionRow>
    );
  }
  if (!neighborDate) return null;
  return (
    <SuggestionRow
      t={t}
      testID="neighbor-date-suggestion"
      label={t.suggestionNeighborSeriesLabel}
      acceptLabel={t.suggestionVerifyAction}
      onAccept={() => onAccept(neighborDate.dateText)}
    >
      <strong>{neighborDate.displayLabel}</strong>
    </SuggestionRow>
  );
}
