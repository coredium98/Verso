import { TILE_SIZE, type PhotoView } from "../../hooks/usePhotoView";
import type { TranslationCatalog } from "../../i18n/types";
import { isPhotoSort } from "../../utils/photoSort";

interface ViewOptionsProps {
  view: PhotoView;
  /** Only the contact sheet has tiles. */
  hasTiles: boolean;
  t: TranslationCatalog;
}

/** The order of the photos and the size of their tiles. */
export function ViewOptions({ view, hasTiles, t }: ViewOptionsProps) {
  return (
    <div className="studio-view-options">
      <select
        className="select-field"
        aria-label={t.photoSortLabel}
        title={t.photoSortLabel}
        value={view.sort}
        onChange={(event) => {
          if (isPhotoSort(event.target.value)) view.changeSort(event.target.value);
        }}
      >
        <option value="name">{t.photoSortName}</option>
        <option value="oldest">{t.photoSortOldest}</option>
        <option value="newest">{t.photoSortNewest}</option>
        <option value="modified">{t.photoSortModified}</option>
        <option value="rating">{t.photoSortRating}</option>
      </select>
      {hasTiles && (
        <input
          type="range"
          className="studio-size-slider"
          aria-label={t.photoSizeLabel}
          title={t.photoSizeLabel}
          min={TILE_SIZE.min}
          max={TILE_SIZE.max}
          step={10}
          value={view.tileSize}
          onChange={(event) => view.changeTileSize(Number(event.target.value))}
        />
      )}
    </div>
  );
}
