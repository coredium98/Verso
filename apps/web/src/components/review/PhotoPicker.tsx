import type { MediaMetadataDTO } from "../../types/domain";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { SfIcon } from "../SfIcons";

interface PhotoPickerProps {
  label: string;
  photos: MediaMetadataDTO[];
  leftOut: Set<string>;
  disabled: boolean;
  onToggle: (filePath: string) => void;
}

/** Photos of a group. A click takes one out, or puts it back. */
export function PhotoPicker({ label, photos, leftOut, disabled, onToggle }: PhotoPickerProps) {
  return (
    <div className="photo-picker" role="group" aria-label={label}>
      {photos.map(({ filePath, filename, modifiedAtUnixMs }) => {
        const isChosen = !leftOut.has(filePath);
        return (
          <button
            key={filePath}
            type="button"
            className="photo-picker-item"
            aria-pressed={isChosen}
            aria-label={filename}
            title={filename}
            disabled={disabled}
            onClick={() => onToggle(filePath)}
          >
            <img
              src={buildThumbUrl(filePath, 180, { mtime: modifiedAtUnixMs })}
              alt=""
              loading="lazy"
            />
            {isChosen && <SfIcon name="checkmark" size={18} />}
          </button>
        );
      })}
    </div>
  );
}
