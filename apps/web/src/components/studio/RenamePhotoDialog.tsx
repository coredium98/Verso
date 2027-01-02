import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO } from "../../types/domain";
import { NameDialog } from "../NameDialog";

interface RenamePhotoDialogProps {
  photo: MediaMetadataDTO;
  t: TranslationCatalog;
  onRename: (name: string) => Promise<boolean>;
  onClose: () => void;
}

/** Asks for the new name of a photo. Its extension cannot change. */
export function RenamePhotoDialog({ photo, t, onRename, onClose }: RenamePhotoDialogProps) {
  const dot = photo.filename.lastIndexOf(".");
  const [stem, extension] =
    dot > 0 ? [photo.filename.slice(0, dot), photo.filename.slice(dot)] : [photo.filename, ""];
  return (
    <NameDialog
      title={t.renamePhotoTitle}
      label={t.renamePhotoLabel}
      initialName={stem}
      suffix={extension}
      confirmLabel={t.renamePhotoConfirm}
      t={t}
      onConfirm={onRename}
      onClose={onClose}
    />
  );
}
