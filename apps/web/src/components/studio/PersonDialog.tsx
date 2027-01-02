import { useMemo, useState } from "react";
import { suggestNames, useContactSearch } from "../../hooks/useContactSearch";
import { useConfirm } from "../../hooks/useConfirm";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import { Dialog } from "../Dialog";

const MAX_NAMES = 6;

interface PersonDialogProps {
  wrongName: string;
  photoCount: number;
  knownPeople: string[];
  t: TranslationCatalog;
  /** An empty name takes the wrong one away. False when nothing was done: the dialog stays open. */
  onConfirm: (name: string) => Promise<boolean>;
  onClose: () => void;
}

/** Gives the right name to someone that was taken for someone else. */
export function PersonDialog({
  wrongName,
  photoCount,
  knownPeople,
  t,
  onConfirm,
  onClose,
}: PersonDialogProps) {
  const [name, setName] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const contacts = useContactSearch(name);
  const names = useMemo(() => {
    const others = knownPeople.filter((person) => person !== wrongName);
    return isTyping && name.trim() ? suggestNames(name, contacts, others, MAX_NAMES) : [];
  }, [contacts, isTyping, knownPeople, name, wrongName]);
  const { isBusy, confirm } = useConfirm(onClose);
  const typed = name.trim();
  const values = { name: wrongName, count: photoCount };
  return (
    <Dialog title={t.whoIsReallyTitle} className="alert-dialog" busy={isBusy} onClose={onClose}>
      <h2 className="alert-title">{t.whoIsReallyTitle}</h2>
      <p className="muted-note">{fill(t.wrongPersonNote, values)}</p>
      <input
        type="text"
        className="input-field"
        aria-label={t.rightNameLabel}
        placeholder={t.rightNameLabel}
        value={name}
        autoFocus
        onChange={(event) => {
          setName(event.target.value);
          setIsTyping(true);
        }}
      />
      {names.length > 0 && (
        <div className="studio-place-dropdown">
          {names.map((found) => (
            <button
              key={found.name}
              type="button"
              className="studio-place-option"
              onClick={() => {
                setName(found.name);
                setIsTyping(false);
              }}
            >
              <span className="studio-place-option-label">{found.name}</span>
              <span className="studio-place-source">
                {found.isContact ? t.faceModalContactsHint : t.folderSourceLabel}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="alert-buttons">
        <button type="button" className="btn" onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={isBusy || typed === wrongName}
          onClick={() => void confirm(() => onConfirm(typed))}
        >
          {typed ? t.changeNameAction : t.removeNameAction}
        </button>
      </div>
    </Dialog>
  );
}
