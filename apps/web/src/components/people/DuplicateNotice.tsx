import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import { SfIcon } from "../SfIcons";

interface DuplicateNoticeProps {
  /** The number of files that are copies of another one. */
  copies: number;
  total: number;
  showCopies: boolean;
  t: TranslationCatalog;
  onToggle: () => void;
}

/** Says that the copies of a photo are shown together, or one by one. */
export function DuplicateNotice({ copies, total, showCopies, t, onToggle }: DuplicateNoticeProps) {
  if (copies === 0) return null;
  const [one, many] = showCopies
    ? [t.peopleClusterShowingDuplicateCopySingle, t.peopleClusterShowingDuplicateCopies]
    : [t.peopleClusterDuplicateCopyGroupedSingle, t.peopleClusterDuplicateCopiesGrouped];
  return (
    <div className="people-cluster-dup-bar" data-testid="people-cluster-dup-bar">
      <span className="people-cluster-dup-bar-text">
        <SfIcon name="doc.on.doc" size={13} />
        <span>{fill(copies === 1 ? one : many, { copies, total })}</span>
      </span>
      <button
        type="button"
        className="btn btn-quiet studio-compact-btn people-cluster-dup-toggle"
        data-testid="people-cluster-dup-toggle"
        onClick={onToggle}
      >
        {showCopies
          ? t.peopleClusterGroupDuplicatesButton
          : fill(t.peopleClusterShowAllFilesButton, { total })}
      </button>
    </div>
  );
}
