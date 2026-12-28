import { useState } from "react";
import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO } from "../../types/domain";
import { Dialog } from "../Dialog";

interface RenamePhotoDialogProps {
  photo: MediaMetadataDTO;
  t: TranslationCatalog;
  onRename: (name: string) => void;
  onClose: () => void;
}

/** Asks for the new name of a photo. Its extension cannot change. */
export function RenamePhotoDialog({ photo, t, onRename, onClose }: RenamePhotoDialogProps) {
  const dot = photo.filename.lastIndexOf(".");
  const [stem, extension] =
    dot > 0 ? [photo.filename.slice(0, dot), photo.filename.slice(dot)] : [photo.filename, ""];
  const [name, setName] = useState(stem);
  const canRename = name.trim().length > 0 && name.trim() !== stem;
  return (
    <Dialog title={t.renamePhotoTitle} className="alert-dialog" onClose={onClose}>
      <h2 className="alert-title">{t.renamePhotoTitle}</h2>
      <label className="photo-name-field">
        <input
          type="text"
          className="input-field"
          aria-label={t.renamePhotoLabel}
          value={name}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
        />
        <span className="meta-muted">{extension}</span>
      </label>
      <div className="alert-buttons">
        <button type="button" className="btn" onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={!canRename}
          onClick={() => onRename(name.trim())}
        >
          {t.renamePhotoConfirm}
        </button>
      </div>
    </Dialog>
  );
}
