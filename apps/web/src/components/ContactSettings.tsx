import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import { useAction } from "../hooks/useAction";
import type { TranslationCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { ContactListDTO, UILanguage } from "../types/domain";
import { formatNumber } from "../utils/format";
import { DialogError } from "./DialogError";

interface ContactSettingsProps {
  t: TranslationCatalog;
  language: UILanguage;
  /** The contacts can give birth years to the photos behind this window. */
  onChanged: () => void;
}

/** Names and birth years brought from Google, Outlook or another service. The Mac app has its own. */
export function ContactSettings({ t, language, onChanged }: ContactSettingsProps) {
  const [contacts, setContacts] = useState<ContactListDTO | null>(null);
  const { running, error, run } = useAction<"import" | "clear">();

  useEffect(() => {
    let isClosed = false;
    versoBridge
      .invoke("getContactList")
      .then((list) => {
        if (!isClosed) setContacts(list);
      })
      // Importing can still work.
      .catch(() => undefined);
    return () => {
      isClosed = true;
    };
  }, []);

  const count = contacts?.count ?? 0;
  const birthYears = contacts?.birthYearCount ?? 0;
  const added = contacts?.addedCount ?? null;
  const years = contacts?.years ?? [];

  const change = (command: "importContacts" | "clearContacts") => async () => {
    setContacts(await versoBridge.invoke(command));
    onChanged();
  };

  return (
    <>
      <div className="settings-row">
        <div className="settings-version-block">
          <span className="settings-row-label">{t.contactsLabel}</span>
          <span className="meta-muted">{t.contactsNote}</span>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={running !== null}
          onClick={() => void run("import", change("importContacts"))}
        >
          {t.contactsImport}
        </button>
      </div>
      {count > 0 && (
        <div className="settings-row">
          <div className="settings-version-block" role="status">
            <span className="settings-row-label">
              {fill(t.contactsCount, { count: formatNumber(count, language) })}
            </span>
            {added !== null && (
              <span className="meta-muted">
                {fill(t.contactsAdded, { count: formatNumber(added, language) })}
              </span>
            )}
            {birthYears > 0 && (
              <span className="meta-muted">
                {fill(t.contactsBirthYears, { count: formatNumber(birthYears, language) })}
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={running !== null}
            onClick={() => void run("clear", change("clearContacts"))}
          >
            {t.contactsForget}
          </button>
        </div>
      )}
      {years.length > 0 && (
        <details className="settings-row">
          <summary>
            {fill(t.contactsYears, { count: formatNumber(years.length, language) })}
          </summary>
          <ul className="contact-years">
            {years.map(({ name, year, contact }) => (
              <li key={name}>
                {name} · {year}{" "}
                <span className="meta-muted">{fill(t.birthFromThisContact, { contact })}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <DialogError message={error} />
    </>
  );
}
