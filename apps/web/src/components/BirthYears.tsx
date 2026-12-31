import { useState } from "react";
import { useAction } from "../hooks/useAction";
import type { BirthYearsFound } from "../hooks/useBirthYears";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import { BirthYearsDialog, type ConfirmedBirth } from "./BirthYearsDialog";
import { ReviewCard } from "./review/ReviewCard";
import { SfIcon } from "./SfIcons";

const MAX_NAMES = 4;

interface BirthYearsProps {
  found: BirthYearsFound;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** The birth years of the contacts, to confirm together for the people of the folder. */
export function BirthYears({ found, t, runCommand, onStatusNotice, onError }: BirthYearsProps) {
  const { people, canAsk, askMac, dismissPeople, dismissAsk } = found;
  const [isOpen, setIsOpen] = useState(false);
  const { running, run } = useAction<"ask" | "confirm">(onError);
  const isBusy = running !== null;
  if (people.length === 0 && !canAsk) return null;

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

  return (
    <section
      className="grouped-tray overview-section ai-queue-section"
      data-testid="birth-years-section"
    >
      <div className="ai-queue-heading-block">
        <h3 className="studio-card-title overview-heading-with-icon">
          <SfIcon name="person.crop.circle" size={16} />
          <span>{t.birthsHeading}</span>
        </h3>
        <span className="form-row-hint">{t.birthsSubtitle}</span>
      </div>
      <div className="ai-queue-grid">
        {people.length > 0 && (
          <ReviewCard
            t={t}
            isBusy={isBusy}
            applyLabel={t.birthsOpen}
            onApply={() => setIsOpen(true)}
            onDismiss={dismissPeople}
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
        {canAsk && (
          <ReviewCard
            t={t}
            isBusy={isBusy}
            applyLabel={t.birthsAskMacAction}
            onApply={() => void run("ask", askMac)}
            onDismiss={dismissAsk}
          >
            <div className="ai-queue-card-copy">
              <span>{t.birthsAskMac}</span>
            </div>
          </ReviewCard>
        )}
      </div>
      {isOpen && people.length > 0 && (
        <BirthYearsDialog
          people={people}
          busy={isBusy}
          t={t}
          onConfirm={confirm}
          onClose={() => setIsOpen(false)}
        />
      )}
    </section>
  );
}
