import type { TranslationCatalog } from "../../i18n/types";

interface UnsavedNoteProps {
  t: TranslationCatalog;
  onDiscard: () => void;
}

/** Says that the text waits with the photo, and takes it away on demand. */
export function UnsavedNote({ t, onDiscard }: UnsavedNoteProps) {
  return (
    <div className="unsaved-note" data-testid="unsaved-note">
      <span>{t.unsavedTextLabel}</span>
      <button type="button" className="btn btn-quiet studio-compact-btn" onClick={onDiscard}>
        {t.discardChangesAction}
      </button>
    </div>
  );
}
