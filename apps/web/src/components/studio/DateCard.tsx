import { useRef } from "react";
import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import type { PhotoSuggestions } from "../../hooks/usePhotoSuggestions";
import type { ScanSuggestionKind } from "../../hooks/useScanInsights";
import type { TranslationCatalog } from "../../i18n/types";
import { SfIcon } from "../SfIcons";
import { SuggestionRow } from "./SuggestionRow";

interface DateCardProps {
  draft: PhotoDraft;
  suggestions: PhotoSuggestions;
  /** No selected photo has a date. */
  isMissing: boolean;
  t: TranslationCatalog;
  onDismissScan: (filePath: string, kind: ScanSuggestionKind) => void;
  onDismiss: (keys: string[]) => void;
}

/** When: any way to write a date, or the calendar. */
export function DateCard({
  draft,
  suggestions,
  isMissing,
  t,
  onDismissScan,
  onDismiss,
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
          t={t}
          onAccept={setDate}
          onDismissScan={onDismissScan}
          onDismiss={onDismiss}
        />
      )}
    </div>
  );
}

interface DateSuggestionProps extends Pick<
  DateCardProps,
  "suggestions" | "t" | "onDismissScan" | "onDismiss"
> {
  onAccept: (date: string) => void;
}

/** The most certain date: printed on the photo, then deduced, then from the photos beside it. */
function DateSuggestion({
  suggestions: { printedDate, predictedDate, neighbor },
  t,
  onAccept,
  onDismissScan,
  onDismiss,
}: DateSuggestionProps) {
  if (printedDate) {
    return (
      <SuggestionRow
        t={t}
        testID="ocr-date-suggestion"
        label={t.suggestionPrintedDateLabel}
        acceptLabel={t.suggestionVerifyAction}
        onAccept={() => onAccept(printedDate.iso)}
        onDismiss={() => onDismissScan(printedDate.filePath, "ocr_date")}
      >
        <strong>{printedDate.iso}</strong>{" "}
        <span className="meta-muted">(« {printedDate.printed} »)</span>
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
