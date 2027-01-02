import type { TranslationCatalog } from "../i18n/types";
import type { ActionLabel } from "../types/domain";

/** "Undo Rename", or "Undo" when there is nothing to undo. */
export function undoStepLabel(step: ActionLabel | null, t: TranslationCatalog): string {
  if (!step) return t.undoRenameAction;
  const labels: Record<ActionLabel, string> = {
    rename: t.undoStepRename,
    move: t.undoStepMove,
    trash: t.undoStepTrash,
    merge: t.undoStepMerge,
    details: t.undoStepDetails,
    rotate: t.undoStepRotate,
    createAlbum: t.undoStepCreateAlbum,
    renameAlbum: t.undoStepRenameAlbum,
    changeAlbumSearch: t.undoStepChangeAlbumSearch,
    removeAlbum: t.undoStepRemoveAlbum,
    addToAlbum: t.undoStepAddToAlbum,
    removeFromAlbum: t.undoStepRemoveFromAlbum,
    stopWatching: t.undoStepStopWatching,
    lifeYears: t.undoStepLifeYears,
    answer: t.undoStepAnswer,
  };
  return labels[step];
}
