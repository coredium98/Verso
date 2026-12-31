import { useRef } from "react";
import type { PhotoDateEstimate } from "../../hooks/useDateEstimate";
import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import type { PhotoSuggestions } from "../../hooks/usePhotoSuggestions";
import type { ScanSuggestionKind } from "../../hooks/useScanInsights";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { UILanguage } from "../../types/domain";
import { formatExistingExifDate } from "../../utils/dateParser";
import type { DateProblem } from "../../utils/photoDates";
import { SfIcon } from "../SfIcons";
import { DateEstimateCard } from "./DateEstimateCard";
import { LifeYearsField } from "./LifeYearsField";
import { SuggestionRow } from "./SuggestionRow";

interface DateCardProps {
  draft: PhotoDraft;
  suggestions: PhotoSuggestions;
  dateEstimate: PhotoDateEstimate;
  /** Why the date of the photo is wrong. */
  problem: DateProblem | null;
  /** No selected photo has a date. */
  isMissing: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onDismissScan: (filePath: string, kind: ScanSuggestionKind) => void;
  onDismiss: (keys: string[]) => void;
  onOpen: (filePath: string) => void;
  onError: (error: unknown) => void;
}

/** When: any way to write a date, or the calendar. */
export function DateCard({
  draft,
  suggestions,
  dateEstimate: { estimate, births, setLifeYear },
  problem,
  isMissing,
  language,
  t,
  onDismissScan,
  onDismiss,
  onOpen,
  onError,
}: DateCardProps) {
  const calendarRef = useRef<HTMLInputElement | null>(null);
  const { date, setDate, parsedDate } = draft;
  const isEmpty = date.trim().length === 0;

  const openCalendar = () => {
    const input = calendarRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") return input.showPicker();
    input.focus();
    input.click();
  };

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
        </div>
      )}
      <div className="studio-date-row">
        <input
          type="text"
          className="input-field"
          style={{ flex: 1 }}
          placeholder={t.studioDateInputPlaceholder}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
        <button
          type="button"
          className="glass-icon-btn studio-calendar-icon-btn"
          title={t.studioPickDateCalendarTitle}
          aria-label={t.studioPickDateCalendarTitle}
          onClick={openCalendar}
        >
          <SfIcon name="calendar" size={15} />
        </button>
        <input
          ref={calendarRef}
          type="date"
          className="studio-hidden-date"
          min="1850-01-01"
          max="2099-12-31"
          tabIndex={-1}
          onChange={(event) => {
            if (event.target.value) setDate(event.target.value);
          }}
        />
      </div>

      {isEmpty ? (
        <span className="form-row-hint" title={t.studioScanPreservedNote}>
          {t.studioDateExamplesHint}
        </span>
      ) : parsedDate ? (
        <div className="studio-date-parsed">
          <span>✓ {parsedDate.displayLabel}</span>
          <span className="studio-date-precision">{parsedDate.precisionLabel}</span>
        </div>
      ) : (
        <span className="studio-date-invalid">{t.studioDateInvalidHint}</span>
      )}

      {isEmpty && isMissing && (
        <DateSuggestion
          suggestions={suggestions}
          language={language}
          t={t}
          onAccept={setDate}
          onDismissScan={onDismissScan}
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

function problemText(problem: DateProblem, t: TranslationCatalog): string {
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
function hasDateSuggestion({ printedDate, predictedDate, neighbor }: PhotoSuggestions): boolean {
  return Boolean(printedDate || predictedDate || neighbor.neighborDateISO);
}

interface DateSuggestionProps extends Pick<
  DateCardProps,
  "suggestions" | "language" | "t" | "onDismissScan" | "onDismiss"
> {
  onAccept: (date: string) => void;
}

/** The most certain date: printed on the photo, then deduced, then from the photos beside it. */
function DateSuggestion({
  suggestions: { printedDate, predictedDate, neighbor },
  language,
  t,
  onAccept,
  onDismissScan,
  onDismiss,
}: DateSuggestionProps) {
  if (printedDate) {
    const { iso, other, printed } = printedDate;
    const label = (date: string) => formatExistingExifDate(date, language) ?? date;
    return (
      <SuggestionRow
        t={t}
        testID="ocr-date-suggestion"
        label={other ? t.suggestionUnclearDateLabel : t.suggestionPrintedDateLabel}
        acceptLabel={other ? label(iso) : t.suggestionVerifyAction}
        onAccept={() => onAccept(iso)}
        other={other ? { label: label(other), onAccept: () => onAccept(other) } : undefined}
        onDismiss={() => onDismissScan(printedDate.filePath, "ocr_date")}
      >
        {!other && <strong>{iso} </strong>}
        <span className="meta-muted">(« {printed} »)</span>
      </SuggestionRow>
    );
  }
  if (predictedDate) {
    return (
      <SuggestionRow
        t={t}
        testID="predicted-date-suggestion"
        acceptTestID="verify-predicted-date-btn"
        label={t.suggestionEventDateLabel}
        acceptLabel={t.suggestionVerifyAction}
        onAccept={() => onAccept(predictedDate.dateInputValue)}
        onDismiss={() => onDismiss([predictedDate.dismissKey])}
      >
        <strong>{predictedDate.displayLabel}</strong>{" "}
        <span className="meta-muted">
          ({predictedDate.confidence}% · {predictedDate.reason})
        </span>
      </SuggestionRow>
    );
  }
  const { neighborDateISO } = neighbor;
  if (!neighborDateISO) return null;
  return (
    <SuggestionRow
      t={t}
      testID="neighbor-date-suggestion"
      label={t.suggestionNeighborSeriesLabel}
      acceptLabel={t.suggestionVerifyAction}
      onAccept={() => onAccept(neighborDateISO)}
    >
      <strong>{neighborDateISO}</strong>
    </SuggestionRow>
  );
}
