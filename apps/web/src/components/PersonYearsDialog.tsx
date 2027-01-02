import { useCallback, useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { KnownPersonDTO } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { ContactLink } from "./ContactLink";
import { Dialog } from "./Dialog";
import { LifeYearsField } from "./studio/LifeYearsField";

interface PersonYearsDialogProps {
  name: string;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onError: (message: string) => void;
  onClose: () => void;
}

/** When someone was born and died, and who it is in the contacts, to correct a mistake. */
export function PersonYearsDialog({
  name,
  t,
  runCommand,
  onError,
  onClose,
}: PersonYearsDialogProps) {
  const [person, setPerson] = useState<KnownPersonDTO | null>(null);
  const read = useCallback(() => versoBridge.invoke("getKnownPerson", { name }), [name]);
  useEffect(() => {
    let isOpen = true;
    read()
      .then((known) => {
        if (isOpen) setPerson(known);
      })
      .catch((error: unknown) => onError(errorMessage(error)));
    return () => {
      isOpen = false;
    };
  }, [onError, read]);

  const link = async (contact: string) => {
    if (!(await runCommand("linkContact", { name, contact }))) return;
    try {
      // The contact that was just chosen can tell the year.
      await versoBridge.invoke("findBirthYears", { names: [name] });
      await runCommand("getSnapshot", {});
      setPerson(await read());
    } catch (error: unknown) {
      onError(errorMessage(error));
    }
  };

  return (
    <Dialog title={t.birthAndContactTitle} className="alert-dialog" onClose={onClose}>
      <h2 className="alert-title">{t.birthAndContactTitle}</h2>
      {person && (
        <LifeYearsField
          person={person}
          t={t}
          onSave={async (command, of, year) => {
            await runCommand(command, { name: of, year });
            setPerson(await read());
          }}
          onError={(error) => onError(errorMessage(error))}
        />
      )}
      {person?.contact && (
        <span className="form-row-hint">{fill(t.knownAsContact, { contact: person.contact })}</span>
      )}
      <ContactLink name={name} t={t} onLink={(contact) => void link(contact)} />
      <div className="alert-buttons">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t.closeAction}
        </button>
      </div>
    </Dialog>
  );
}
