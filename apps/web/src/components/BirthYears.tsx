import { useState } from "react";
import { useAction } from "../hooks/useAction";
import type { BirthYearsFound } from "../hooks/useBirthYears";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { Lives } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { BirthYearsDialog, type ConfirmedBirth } from "./BirthYearsDialog";
import { ReviewCard } from "./review/ReviewCard";
import { LifeYearsField } from "./studio/LifeYearsField";

const MAX_NAMES = 4;
const MAX_FIELDS = 6;

interface BirthYearsProps {
  found: BirthYearsFound;
  lives: Lives;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** The birth years of the people of the folder: from the contacts, or written by hand. */
export function BirthYears({
  found,
  lives,
  t,
  runCommand,
  onStatusNotice,
  onError,
}: BirthYearsProps) {
  const { people, withoutContact, canAsk, isAsking, askMac, importContacts, dismiss } = found;
  const [isOpen, setIsOpen] = useState(false);
  const { running, run } = useAction<"import" | "confirm" | "dismiss">(onError);
  const isBusy = running !== null || isAsking;

  const confirm = (births: ConfirmedBirth[]) =>
    void run("confirm", async () => {
      // A refusal is already shown, and the choices stay on screen.
      if (!(await runCommand("setBirthYears", { people: births }))) return;
      setIsOpen(false);
      onStatusNotice(fill(t.birthsDoneNotice, { count: births.length }));
    });
  const names = people.slice(0, MAX_NAMES).map(({ name, choices }) => {
    const years = choices.map(({ year }) => year).join(t.printedDateOr);
    return `${name} (${years})`;
  });
  const others = withoutContact.length - MAX_FIELDS;

  return (
    <div className="ai-queue-section" data-testid="birth-years-section">
      <span className="form-row-hint">{t.birthsSubtitle}</span>
      {people.length > 0 && (
        <ReviewCard
          t={t}
          isBusy={isBusy}
          applyLabel={t.birthsOpen}
          onApply={() => setIsOpen(true)}
          onDismiss={() => void run("dismiss", () => dismiss(people.map(({ name }) => name)))}
        >
          <div className="ai-queue-card-copy">
            <strong>{fill(t.birthsFound, { count: people.length })}</strong>
            <span className="form-row-hint">
              {names.join(", ")}
              {people.length > MAX_NAMES && "…"}
            </span>
          </div>
        </ReviewCard>
      )}
      {withoutContact.length > 0 && (
        <>
          <div className="births-search">
            <span className="form-row-hint">{canAsk ? t.birthsAskMac : t.birthsNoContact}</span>
            {canAsk && (
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                disabled={isBusy}
                onClick={askMac}
              >
                {t.birthsAskMacAction}
              </button>
            )}
            <button
              type="button"
              className="btn btn-quiet studio-compact-btn"
              disabled={isBusy}
              onClick={() => void run("import", importContacts)}
            >
              {t.birthsImport}
            </button>
          </div>
          <div className="births-fields">
            {withoutContact.slice(0, MAX_FIELDS).map((name) => (
              <div key={name} className="births-field">
                <LifeYearsField
                  person={{
                    name,
                    birthYear: null,
                    deathYear: lives.deathYears[name.toLowerCase()] ?? null,
                  }}
                  t={t}
                  onSave={async (command, person, year) => {
                    await runCommand(command, { name: person, year });
                  }}
                  onError={(error) => onError(errorMessage(error))}
                />
                <button
                  type="button"
                  className="btn btn-quiet studio-compact-btn"
                  aria-label={`${t.birthsUnknown} : ${name}`}
                  disabled={isBusy}
                  onClick={() => void run("dismiss", () => dismiss([name]))}
                >
                  {t.birthsUnknown}
                </button>
              </div>
            ))}
          </div>
          {others > 0 && (
            <span className="form-row-hint">{fill(t.birthsOthers, { count: others })}</span>
          )}
        </>
      )}
      {isOpen && people.length > 0 && (
        <BirthYearsDialog
          people={people}
          busy={isBusy}
          t={t}
          onConfirm={confirm}
          onClose={() => setIsOpen(false)}
        />
      )}
    </div>
  );
}
