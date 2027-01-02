import { useRef } from "react";
import type { TranslationCatalog } from "../../i18n/types";
import { useAnswer } from "../../hooks/useAnswer";
import type { TypedDateDTO } from "../../types/domain";
import { SfIcon } from "../SfIcons";

/** `5 7 94` has several readings, and only the person knows which one is right. */
function UnclearDate({
  text,
  onChoose,
  t,
}: {
  text: string;
  onChoose: (date: string) => void;
  t: TranslationCatalog;
}) {
  const { answer } = useAnswer("readUnclearDate", { text }, { scope: text, change: t });
  if (!answer) return null;
  if (answer.length === 0) {
    return <span className="studio-date-invalid">{t.studioDateInvalidHint}</span>;
  }
  return (
    <div className="studio-date-row" role="group" aria-label={t.studioWhichDate}>
      <span className="form-row-hint">{t.studioWhichDate}</span>
      {answer.map(({ displayLabel }) => (
        <button
          key={displayLabel}
          type="button"
          className="btn"
          onClick={() => onChoose(displayLabel)}
        >
          {displayLabel}
        </button>
      ))}
    </div>
  );
}

interface DateFieldProps {
  date: string;
  /** What Verso understands. `undefined` while it reads. */
  typedDate: TypedDateDTO | null | undefined;
  onChange: (date: string) => void;
  t: TranslationCatalog;
}

/** Any way to write a date, or the calendar, with what Verso understands. */
export function DateField({ date, typedDate, onChange, t }: DateFieldProps) {
  const precisions: Record<TypedDateDTO["precision"], string> = {
    exact: t.datePrecisionExact,
    monthYear: t.datePrecisionMonth,
    year: t.datePrecisionYear,
    circa: t.datePrecisionApproximate,
  };
  const calendarRef = useRef<HTMLInputElement | null>(null);
  const openCalendar = () => {
    const input = calendarRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") return input.showPicker();
    input.focus();
    input.click();
  };

  return (
    <>
      <div className="studio-date-row">
        <input
          type="text"
          className="input-field"
          style={{ flex: 1 }}
          aria-label={t.studioWhenHeading}
          placeholder={t.studioDateInputPlaceholder}
          value={date}
          onChange={(event) => onChange(event.target.value)}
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
            if (event.target.value) onChange(event.target.value);
          }}
        />
      </div>
      {date.trim().length === 0 ? (
        <span className="form-row-hint" title={t.studioScanPreservedNote}>
          {t.studioDateExamplesHint}
        </span>
      ) : typedDate ? (
        <div className="studio-date-parsed">
          <span>✓ {typedDate.displayLabel}</span>
          <span className="studio-date-precision">{precisions[typedDate.precision]}</span>
        </div>
      ) : typedDate === null ? (
        <UnclearDate text={date.trim()} onChoose={onChange} t={t} />
      ) : null}
    </>
  );
}
