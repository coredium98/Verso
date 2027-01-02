import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import { PickOrCreateDialog } from "./PickOrCreateDialog";

interface MovePhotosDialogProps {
  photoCount: number;
  /** Paths inside the watched folder. */
  folders: string[];
  t: TranslationCatalog;
  onMove: (folder: string) => Promise<boolean>;
  onMoveToNewFolder: (name: string) => Promise<boolean>;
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
  return (
    <PickOrCreateDialog
      title={fill(t.movePhotosTitle, { count: photoCount })}
      placeholder={t.movePhotosSearchPlaceholder}
      icon="folder"
      choices={folders.map((path) => ({ id: path, label: path }))}
      confirmLabel={t.movePhotosConfirm}
      createLabel={t.movePhotosCreateConfirm}
      describeNew={(name) => fill(t.movePhotosNewFolderHint, { name })}
      canCreate={(name) => !/[\\/]/.test(name)}
      t={t}
      onPick={onMove}
      onCreate={onMoveToNewFolder}
      onClose={onClose}
    />
  );
}
