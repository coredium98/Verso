import { useState } from "react";
import { useConfirm } from "../hooks/useConfirm";
import type { TranslationCatalog } from "../i18n/types";
import { Dialog } from "./Dialog";

interface NameDialogProps {
  title: string;
  /** Says what the text field is for. */
  label: string;
  hint?: string;
  placeholder?: string;
  initialName?: string;
  /** Shown after the field, such as the extension of a file. */
  suffix?: string;
  confirmLabel: string;
  t: TranslationCatalog;
  /** False when nothing was done: the dialog then stays open. */
  onConfirm: (name: string) => Promise<boolean>;
  onClose: () => void;
}

/** Asks for a new name. */
export function NameDialog({
  title,
  label,
  hint,
  placeholder,
  initialName = "",
  suffix,
  confirmLabel,
  t,
  onConfirm,
  onClose,
}: NameDialogProps) {
  const [name, setName] = useState(initialName);
  const { isBusy, confirm } = useConfirm(onClose);
  const canConfirm = !isBusy && name.trim().length > 0 && name.trim() !== initialName;
  return (
    <Dialog title={title} className="alert-dialog" busy={isBusy} onClose={onClose}>
      <h2 className="alert-title">{title}</h2>
      {hint && <p className="muted-note">{hint}</p>}
      <label className="photo-name-field">
        <input
          type="text"
          className="input-field"
          aria-label={label}
          placeholder={placeholder}
          value={name}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
        />
        {suffix && <span className="meta-muted">{suffix}</span>}
      </label>
      <div className="alert-buttons">
        <button type="button" className="btn" onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={!canConfirm}
          onClick={() => void confirm(() => onConfirm(name.trim()))}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
