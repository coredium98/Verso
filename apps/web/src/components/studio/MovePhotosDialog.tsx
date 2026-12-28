import { useState } from "react";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import { foldText } from "../../utils/text";
import { Dialog } from "../Dialog";
import { SfIcon } from "../SfIcons";

interface MovePhotosDialogProps {
  photoCount: number;
  /** Paths inside the watched folder. */
  folders: string[];
  t: TranslationCatalog;
  onMove: (folder: string) => void;
  onMoveToNewFolder: (name: string) => void;
  onClose: () => void;
}

/** Chooses the folder of some photos. A name that does not exist yet makes a new folder. */
export function MovePhotosDialog({
  photoCount,
  folders,
  t,
  onMove,
  onMoveToNewFolder,
  onClose,
}: MovePhotosDialogProps) {
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const name = typed.trim();
  const found = folders.filter((folder) => foldText(folder).includes(foldText(name)));
  const folder = chosen !== null && found.includes(chosen) ? chosen : null;
  // With a single match, Return is enough.
  const target = folder ?? (name && found.length === 1 ? found[0] : null);
  const isNew = name.length > 0 && !/[\\/]/.test(name) && found.length === 0;
  const title = fill(t.movePhotosTitle, { count: photoCount });
  return (
    <Dialog title={title} className="alert-dialog trim-dialog" onClose={onClose}>
      <h2 className="alert-title">{title}</h2>
      <input
        type="text"
        className="input-field"
        placeholder={t.movePhotosSearchPlaceholder}
        aria-label={t.movePhotosSearchPlaceholder}
        value={typed}
        autoFocus
        onChange={(event) => setTyped(event.target.value)}
      />
      <div className="move-folder-list" role="listbox" aria-label={title}>
        {found.map((path) => (
          <button
            key={path}
            type="button"
            role="option"
            aria-selected={path === target}
            className={`move-folder-row ${path === target ? "is-selected" : ""}`}
            onClick={() => setChosen(path)}
            onDoubleClick={() => onMove(path)}
          >
            <SfIcon name="folder" size={13} />
            <span>{path}</span>
          </button>
        ))}
        {isNew && <p className="muted-note">{fill(t.movePhotosNewFolderHint, { name })}</p>}
      </div>
      <div className="alert-buttons">
        <button type="button" className="btn" onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={!isNew && target === null}
          onClick={() => {
            if (isNew) onMoveToNewFolder(name);
            else if (target !== null) onMove(target);
          }}
        >
          {isNew ? t.movePhotosCreateConfirm : t.movePhotosConfirm}
        </button>
      </div>
    </Dialog>
  );
}
