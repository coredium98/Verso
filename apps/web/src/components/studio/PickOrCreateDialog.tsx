import { useState } from "react";
import type { TranslationCatalog } from "../../i18n/types";
import { foldText } from "../../utils/text";
import { Dialog } from "../Dialog";
import { SfIcon, type SfIconName } from "../SfIcons";

interface PickOrCreateDialogProps {
  title: string;
  placeholder: string;
  icon: SfIconName;
  choices: Array<{ id: string; label: string }>;
  confirmLabel: string;
  createLabel: string;
  /** The row that makes something new with the typed name. */
  describeNew: (name: string) => string;
  canCreate?: (name: string) => boolean;
  t: TranslationCatalog;
  onPick: (id: string) => void;
  onCreate: (name: string) => void;
  onClose: () => void;
}

/** Chooses one of the places for some photos, or makes a new one with the typed name. */
export function PickOrCreateDialog({
  title,
  placeholder,
  icon,
  choices,
  confirmLabel,
  createLabel,
  describeNew,
  canCreate = () => true,
  t,
  onPick,
  onCreate,
  onClose,
}: PickOrCreateDialogProps) {
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState<string | "new" | null>(null);
  const name = typed.trim();
  const found = choices.filter(({ label }) => foldText(label).includes(foldText(name)));
  const isKnown = choices.some(({ label }) => foldText(label) === foldText(name));
  const offersNew = name.length > 0 && !isKnown && canCreate(name);
  const picked = found.find(({ id }) => id === chosen);
  // With a single match, or none, Return is enough.
  const only = name && found.length === 1 ? found[0] : undefined;
  const isNew = offersNew && (chosen === "new" || (!picked && found.length === 0));
  const target = isNew ? undefined : (picked ?? only);

  const row = (id: string, label: string, isSelected: boolean, confirm: () => void) => (
    <button
      key={id}
      type="button"
      role="option"
      aria-selected={isSelected}
      className={`move-folder-row ${isSelected ? "is-selected" : ""}`}
      onClick={() => setChosen(id)}
      onDoubleClick={confirm}
    >
      <SfIcon name={id === "new" ? "plus" : icon} size={13} />
      <span>{label}</span>
    </button>
  );

  return (
    <Dialog title={title} className="alert-dialog trim-dialog" onClose={onClose}>
      <h2 className="alert-title">{title}</h2>
      <input
        type="text"
        className="input-field"
        placeholder={placeholder}
        aria-label={placeholder}
        value={typed}
        autoFocus
        onChange={(event) => {
          setTyped(event.target.value);
          setChosen(null);
        }}
      />
      <div className="move-folder-list" role="listbox" aria-label={title}>
        {found.map(({ id, label }) => row(id, label, id === target?.id, () => onPick(id)))}
        {offersNew && row("new", describeNew(name), isNew, () => onCreate(name))}
      </div>
      <div className="alert-buttons">
        <button type="button" className="btn" onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={!isNew && !target}
          onClick={() => {
            if (isNew) onCreate(name);
            else if (target) onPick(target.id);
          }}
        >
          {isNew ? createLabel : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
