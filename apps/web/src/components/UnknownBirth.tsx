import { useState } from "react";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import { errorMessage } from "../utils/errors";
import { PersonNameField } from "./people/PersonNameField";
import { LifeYearsField } from "./studio/LifeYearsField";

const NO_ONE: string[] = [];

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
  const [chosen, setChosen] = useState<string | null>(null);
  const link = () => {
    const contactName = chosen?.trim();
    if (!contactName) return;
    setChosen(null);
    void runCommand("linkContact", { name, contact: contactName });
  };

  return (
    <div className="births-person">
      <div className="births-field">
        <LifeYearsField
          person={{ name, birthYear: null, deathYear }}
          t={t}
          onSave={async (command, person, year) => {
            await runCommand(command, { name: person, year });
          }}
          onError={(error) => onError(errorMessage(error))}
        />
        {canChooseContact && (
          <button
            type="button"
            className="btn btn-quiet studio-compact-btn"
            aria-label={`${t.birthsChooseContact} ${name}`}
            aria-expanded={chosen !== null}
            disabled={isBusy}
            onClick={() => setChosen(chosen === null ? "" : null)}
          >
            {t.birthsChooseContact}
          </button>
        )}
        <button
          type="button"
          className="btn btn-quiet studio-compact-btn"
          aria-label={`${t.birthsUnknown} : ${name}`}
          disabled={isBusy}
          onClick={onUnknown}
        >
          {t.birthsUnknown}
        </button>
      </div>
      {contact && (
        <span className="form-row-hint">{fill(t.birthsContactWithoutYear, { contact })}</span>
      )}
      {chosen !== null && (
        <div role="group" aria-label={fill(t.birthsWhoInContacts, { name })}>
          <span className="form-row-hint">{fill(t.birthsWhoInContacts, { name })}</span>
          <div className="births-field">
            <PersonNameField
              name={chosen}
              knownPeople={NO_ONE}
              t={t}
              onChange={setChosen}
              onSubmit={link}
              onCancel={() => setChosen(null)}
            />
            <button
              type="button"
              className="btn btn-secondary studio-compact-btn"
              disabled={!chosen.trim()}
              onClick={link}
            >
              {t.birthsUseContact}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
