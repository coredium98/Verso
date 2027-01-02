import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { AlbumDTO } from "../../types/domain";
import { NameDialog } from "../NameDialog";
import { PickOrCreateDialog } from "./PickOrCreateDialog";

interface AlbumPickerDialogProps {
  photoCount: number;
  albums: AlbumDTO[];
  t: TranslationCatalog;
  onPick: (albumID: string) => Promise<boolean>;
  onCreate: (name: string) => Promise<boolean>;
  onClose: () => void;
}

/** Chooses the album of some photos. Smart albums choose their photos themselves. */
export function AlbumPickerDialog({
  photoCount,
  albums,
  t,
  onPick,
  onCreate,
  onClose,
}: AlbumPickerDialogProps) {
  const choices = albums.filter((album) => album.search === null);
  const title = fill(t.albumAddTitle, { count: photoCount });
  if (choices.length === 0) {
    return (
      <NameDialog
        title={title}
        label={t.albumNameLabel}
        placeholder={t.albumNameLabel}
        confirmLabel={t.albumCreateConfirm}
        t={t}
        onConfirm={onCreate}
        onClose={onClose}
      />
    );
  }
  return (
    <PickOrCreateDialog
      title={title}
      placeholder={t.albumSearchPlaceholder}
      icon="photo.on.rectangle"
      choices={choices.map(({ id, name }) => ({ id, label: name }))}
      confirmLabel={t.albumAddConfirm}
      createLabel={t.albumCreateConfirm}
      describeNew={(name) => fill(t.albumNewHint, { name })}
      t={t}
      onPick={onPick}
      onCreate={onCreate}
      onClose={onClose}
    />
  );
}
