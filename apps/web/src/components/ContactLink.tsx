import { useState, type ReactNode } from "react";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import { PersonNameField } from "./people/PersonNameField";

const NO_ONE: string[] = [];

interface ContactLinkProps {
  name: string;
  /** No contact can be chosen: only the line stays. */
  isHidden?: boolean;
  isDisabled?: boolean;
  t: TranslationCatalog;
  onLink: (contact: string) => void;
  /** What is on the line of the button, before and after it. */
  before?: ReactNode;
  after?: ReactNode;
}

/** A button that asks who someone is in the contacts. */
export function ContactLink({
  name,
  isHidden = false,
  isDisabled = false,
  t,
  onLink,
  before,
  after,
}: ContactLinkProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const link = () => {
    const contact = chosen?.trim();
    if (!contact) return;
    setChosen(null);
    onLink(contact);
  };
  return (
    <>
      <div className="births-field">
        {before}
        {!isHidden && (
          <button
            type="button"
            // Alone on its line, it must look like a button.
            className={`btn ${before ? "btn-quiet" : "btn-secondary"} studio-compact-btn`}
            aria-label={`${t.birthsChooseContact} ${name}`}
            aria-expanded={chosen !== null}
            disabled={isDisabled}
            onClick={() => setChosen(chosen === null ? "" : null)}
          >
            {t.birthsChooseContact}
          </button>
        )}
        {after}
      </div>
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
    </>
  );
}
