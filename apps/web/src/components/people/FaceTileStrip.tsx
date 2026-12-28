import { useEffect, useRef } from "react";
import type { ReviewFace } from "../../hooks/usePeopleAnalysis";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import {
  formatFaceSourcePath,
  leafFolderLabel,
  middleTruncateFilename,
  type FaceTileDisplayGroup,
} from "../../utils/faceClusterDisplay";
import { faceThumbUrl } from "../../utils/thumbUrl";

const MAX_NAME_LENGTH = 18;

function IndeterminateCheckbox({
  checked,
  indeterminate,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  indeterminate: boolean;
  onChange: () => void;
  ariaLabel: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);
  return (
    <input
      ref={inputRef}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={ariaLabel}
    />
  );
}

interface FaceTileProps {
  face: ReviewFace;
  /** The faces that the checkbox stands for: this one, and its copies when they are together. */
  faceIDs: string[];
  checkedIDs: Set<string>;
  /** This face is one of several copies, each shown on its own. */
  isCopy: boolean;
  t: TranslationCatalog;
  onToggle: (ids: string[], isChecked: boolean) => void;
  onShowCopies: () => void;
  onQuickLook: (filePath: string) => void;
}

function FaceTile({
  face,
  faceIDs,
  checkedIDs,
  isCopy,
  t,
  onToggle,
  onShowCopies,
  onQuickLook,
}: FaceTileProps) {
  const checkedCount = faceIDs.filter((id) => checkedIDs.has(id)).length;
  const isChecked = checkedCount === faceIDs.length;
  const isStack = faceIDs.length > 1;
  const stackTooltip = fill(t.peopleClusterStackTooltip, { count: faceIDs.length });
  const path = formatFaceSourcePath(face.filename, face.relativeFolder);
  const folder = leafFolderLabel(face.relativeFolder);
  const className = [
    "overview-suggestion-tile",
    checkedCount > 0 && "is-checked",
    isStack && "is-stack",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <label
      className={className}
      title={isStack ? `${path}\n${stackTooltip}` : path}
      onDoubleClick={() => onQuickLook(face.filePath)}
    >
      <div className="overview-suggestion-tile-head">
        <IndeterminateCheckbox
          checked={isChecked}
          indeterminate={checkedCount > 0 && !isChecked}
          onChange={() => onToggle(faceIDs, !isChecked)}
          ariaLabel={face.filename}
        />
        <span className="overview-suggestion-meta">{face.scorePct}%</span>
      </div>
      <div className="overview-suggestion-avatar-wrap">
        <img
          src={faceThumbUrl(face, face.faceRegion, 96)}
          alt={face.filename}
          loading="lazy"
          decoding="async"
          className="overview-suggestion-face"
        />
        {isStack && (
          <button
            type="button"
            className="overview-suggestion-stack-pill"
            data-testid="face-tile-stack-badge"
            title={stackTooltip}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onShowCopies();
            }}
          >
            ×{faceIDs.length}
          </button>
        )}
      </div>
      <div className="overview-suggestion-caption">
        <span className="overview-suggestion-filename">
          {middleTruncateFilename(face.filename, MAX_NAME_LENGTH)}
        </span>
        {folder && <span className="overview-suggestion-folder">{folder}</span>}
        {isCopy && (
          <span className="overview-suggestion-dup-pill">{t.peopleClusterDuplicateBadge}</span>
        )}
      </div>
    </label>
  );
}

interface FaceTileStripProps extends Pick<
  FaceTileProps,
  "checkedIDs" | "t" | "onToggle" | "onShowCopies" | "onQuickLook"
> {
  tiles: FaceTileDisplayGroup<ReviewFace>[];
  /** Shows each copy of a photo on its own. */
  showCopies: boolean;
}

/** The faces of a group, to keep or to leave out. */
export function FaceTileStrip({ tiles, showCopies, ...tileProps }: FaceTileStripProps) {
  return (
    <div className="overview-suggestion-strip">
      {tiles.flatMap(({ groupKey, primary, members, isDuplicateStack }) =>
        showCopies ? (
          members.map((face) => (
            <FaceTile
              key={face.id}
              {...tileProps}
              face={face}
              faceIDs={[face.id]}
              isCopy={isDuplicateStack}
            />
          ))
        ) : (
          <FaceTile
            key={groupKey}
            {...tileProps}
            face={primary}
            faceIDs={members.map((face) => face.id)}
            isCopy={false}
          />
        ),
      )}
    </div>
  );
}
