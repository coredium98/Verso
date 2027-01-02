import type { RunCommand } from "../hooks/usePhotoFiles";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import { errorMessage } from "../utils/errors";
import { ContactLink } from "./ContactLink";
import { LifeYearsField } from "./studio/LifeYearsField";

interface UnknownBirthProps {
  name: string;
  deathYear: number | null;
  /** The contact of this person, which does not say the year. */
  contact: string | null;
  canChooseContact: boolean;
  isBusy: boolean;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onUnknown: () => void;
  onError: (message: string) => void;
}

/** Someone whose birth year no contact tells, or whose contact has another name. */
export function UnknownBirth({
  name,
  deathYear,
  contact,
  canChooseContact,
  isBusy,
  t,
  runCommand,
  onUnknown,
  onError,
}: UnknownBirthProps) {
  return (
    <div className="births-person">
      <ContactLink
        name={name}
        isHidden={!canChooseContact}
        isDisabled={isBusy}
        t={t}
        onLink={(contactName) => void runCommand("linkContact", { name, contact: contactName })}
        before={
          <LifeYearsField
            person={{ name, birthYear: null, deathYear }}
            t={t}
            onSave={async (command, person, year) => {
              await runCommand(command, { name: person, year });
            }}
            onError={(error) => onError(errorMessage(error))}
          />
        }
        after={
          <button
            type="button"
            className="btn btn-quiet studio-compact-btn"
            aria-label={`${t.birthsUnknown} : ${name}`}
            disabled={isBusy}
            onClick={onUnknown}
          >
            {t.birthsUnknown}
          </button>
        }
      />
      {contact && (
        <span className="form-row-hint">{fill(t.birthsContactWithoutYear, { contact })}</span>
      )}
    </div>
  );
}
