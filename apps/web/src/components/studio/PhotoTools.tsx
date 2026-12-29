import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO } from "../../types/domain";
import { SfIcon } from "../SfIcons";

interface PhotoToolsProps {
  /** The photo, when only one is selected. */
  photo: MediaMetadataDTO | null;
  isSaving: boolean;
  isSplitting: boolean;
  t: TranslationCatalog;
  onTagFaces: (photo: MediaMetadataDTO) => void;
  onRotate: (degreesClockwise: number) => void;
  onCrop: (photo: MediaMetadataDTO) => void;
  onRestore: (photo: MediaMetadataDTO) => void;
  onSplit: (filePath: string) => void;
}

/** What can be done with the picture itself. */
export function PhotoTools({
  photo,
  isSaving,
  isSplitting,
  t,
  onTagFaces,
  onRotate,
  onCrop,
  onRestore,
  onSplit,
}: PhotoToolsProps) {
  const faceCount = photo?.faceRegions?.length ?? 0;
  return (
    <>
      <div className="studio-quick-tools-row">
        {photo && (
          <>
            <button
              type="button"
              className="studio-faces-pill-btn"
              onClick={() => onTagFaces(photo)}
            >
              <SfIcon name="person.crop.circle" size={16} />
              <span>{t.studioTagFacesButton}</span>
              {faceCount > 0 && <span className="studio-faces-badge">{faceCount}</span>}
            </button>
          </>
        )}
        <button
          type="button"
          className="btn btn-secondary studio-compact-btn"
          title={t.rotateLeftTooltip}
          disabled={isSaving}
          onClick={() => onRotate(270)}
        >
          ↺ 90°
        </button>
        <button
          type="button"
          className="btn btn-secondary studio-compact-btn"
          title={t.rotateRightTooltip}
          disabled={isSaving}
          onClick={() => onRotate(90)}
        >
          ↻ 90°
        </button>
      </div>

      {photo && (
        <div className="studio-quick-tools-row">
          <button
            type="button"
            className="btn btn-secondary studio-compact-btn"
            title={t.cropTitle}
            onClick={() => onCrop(photo)}
          >
            <SfIcon name="crop" size={13} />
            <span>{t.cropButton}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary studio-compact-btn"
            onClick={() => onRestore(photo)}
          >
            <SfIcon name="sparkles" size={13} />
            <span>{t.scanRestoreColorButton}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary studio-compact-btn"
            disabled={isSplitting}
            onClick={() => onSplit(photo.filePath)}
          >
            <span>{isSplitting ? "…" : t.scanSplitFlatbedButton}</span>
          </button>
        </div>
      )}
    </>
  );
}
