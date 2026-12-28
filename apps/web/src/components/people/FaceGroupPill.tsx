import type { FaceGroup } from "../../hooks/usePeopleAnalysis";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import { faceThumbUrl } from "../../utils/thumbUrl";

interface FaceGroupPillProps {
  group: FaceGroup;
  /** Read by screen readers when nobody is known yet, such as "#2". */
  fallbackName: string;
  isActive: boolean;
  t: TranslationCatalog;
  onSelect: () => void;
}

/** A face with the number of photos where it was found. */
export function FaceGroupPill({ group, fallbackName, isActive, t, onSelect }: FaceGroupPillProps) {
  const { personName, faces, tiles } = group;
  const lead = tiles[0]?.primary;
  if (!lead) return null;
  const unique = tiles.length;
  const copies = faces.length - unique;
  const copiesTooltip =
    copies > 0
      ? fill(t.peopleClusterPillWithCopiesTooltip, { unique, total: faces.length, copies })
      : undefined;
  const className = [
    "people-cluster-pill",
    personName !== null && "is-known",
    isActive && "is-active",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button
      type="button"
      className={className}
      title={[personName, copiesTooltip].filter(Boolean).join(": ") || undefined}
      onClick={onSelect}
    >
      <div className="people-cluster-avatar-wrap">
        <img
          src={faceThumbUrl(lead, lead.faceRegion, 88)}
          alt={personName ?? fallbackName}
          loading="lazy"
          decoding="async"
          className="people-cluster-avatar"
        />
        <span className="people-cluster-badge">
          {personName !== null && "+"}
          {unique}
        </span>
      </div>
      <span className="people-cluster-label" title={personName ?? undefined}>
        {personName === null ? t.peopleClusterWhoIsThis : `${personName} ?`}
      </span>
    </button>
  );
}
