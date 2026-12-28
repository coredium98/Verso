import { formatBytes } from "../../utils/format";
import { versoBridge } from "../../bridge/client";
import type { TranslationCatalog } from "../../i18n/types";
import type { DuplicateScanGroupDTO, UILanguage } from "../../types/domain";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { SfIcon } from "../SfIcons";

const MAX_GROUPS = 20;

interface DuplicateGroupsProps {
  groups: DuplicateScanGroupDTO[];
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
}

/** Copies of the same photo, with the best one marked. */
export function DuplicateGroups({ groups, language, t, onQuickLook }: DuplicateGroupsProps) {
  if (groups.length === 0) return null;
  return (
    <section className="grouped-tray overview-section">
      <h3 className="studio-card-title overview-heading-with-icon">
        <SfIcon name="sparkles" size={16} />
        <span>
          {t.overviewDuplicatesHeading} ({groups.length})
        </span>
      </h3>
      <div className="overview-dup-groups">
        {groups.slice(0, MAX_GROUPS).map((group) => (
          <div key={group.groupID} className="overview-dup-group">
            {group.members.map((m) => {
              const thumbUrl = buildThumbUrl(m.filePath, 120, { mtime: m.modifiedAtUnixMs });
              return (
                <div key={m.filePath} className="overview-dup-card">
                  <button
                    type="button"
                    className="overview-dup-thumb-btn"
                    onClick={() => onQuickLook(m.filePath)}
                  >
                    <img
                      src={thumbUrl}
                      alt={m.filename}
                      loading="lazy"
                      decoding="async"
                      className="overview-dup-thumb"
                    />
                  </button>
                  <div className="overview-dup-info">
                    <div className="overview-dup-name-row">
                      <strong className="overview-dup-name" title={m.filename}>
                        {m.filename}
                      </strong>
                      {m.isRecommendedMaster && (
                        <span className="people-cluster-privacy-pill">
                          {t.overviewDuplicateMasterBadge}
                        </span>
                      )}
                    </div>
                    <span className="form-row-hint">
                      {m.pixelWidth && m.pixelHeight
                        ? `${m.pixelWidth} × ${m.pixelHeight} px · `
                        : ""}
                      {formatBytes(m.fileSizeBytes, language)}
                      {typeof m.sharpnessScore === "number"
                        ? ` · ${t.overviewDuplicateSharpnessLabel} ${Math.round(m.sharpnessScore)}/100`
                        : ""}
                      {m.relativeFolder ? ` · ${m.relativeFolder}` : ""}
                    </span>
                    <button
                      type="button"
                      className="btn btn-quiet studio-compact-btn"
                      onClick={() =>
                        void versoBridge.invoke("revealInFinder", { path: m.filePath })
                      }
                    >
                      {t.revealInFinder}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
