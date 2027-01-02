import { useState } from "react";
import { versoBridge } from "../../bridge/client";
import type { TranslationCatalog } from "../../i18n/types";
import type { CopiesToMergeDTO, DuplicateScanGroupDTO, UILanguage } from "../../types/domain";
import { describeCopy } from "../../utils/duplicates";
import { fill } from "../../i18n/fill";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { MergeDialog } from "../MergeDialog";
import { SfIcon } from "../SfIcons";

const MAX_GROUPS = 20;

interface DuplicateGroupsProps {
  groups: DuplicateScanGroupDTO[];
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onMerge: (groups: CopiesToMergeDTO[]) => Promise<unknown>;
  onDismiss: (keys: string[]) => void;
}

/** Copies of the same photo, with the best one marked. */
export function DuplicateGroups({
  groups,
  language,
  t,
  onQuickLook,
  onMerge,
  onDismiss,
}: DuplicateGroupsProps) {
  /** The groups of the dialog. They stay the same while it is open. */
  const [open, setOpen] = useState<DuplicateScanGroupDTO[]>([]);
  const [isWorking, setIsWorking] = useState(false);

  const merge = async (copies: CopiesToMergeDTO[]) => {
    setIsWorking(true);
    // The window says what failed, and the groups that stay are still in the list.
    await onMerge(copies);
    setIsWorking(false);
    setOpen([]);
  };

  if (groups.length === 0 && open.length === 0) return null;
  return (
    <section className="grouped-tray overview-section">
      <div className="overview-dup-heading">
        <h3 className="studio-card-title overview-heading-with-icon">
          <SfIcon name="sparkles" size={16} />
          <span>
            {t.overviewDuplicatesHeading} ({groups.length})
          </span>
        </h3>
        {groups.length > 1 && (
          <button type="button" className="btn btn-secondary" onClick={() => setOpen(groups)}>
            {fill(t.duplicatesMergeAllAction, { count: groups.length })}
          </button>
        )}
      </div>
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
                    <span className="form-row-hint">{describeCopy(m, language, t)}</span>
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
            <div className="overview-dup-choose">
              {/* They only come back with a new photo that looks the same. */}
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => onDismiss(group.members.map((m) => `look_alike:${m.filePath}`))}
              >
                {t.duplicatesKeepAllAction}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setOpen([group])}>
                {t.duplicatesMergeAction}
              </button>
            </div>
          </div>
        ))}
      </div>
      {open.length > 0 && (
        <MergeDialog
          groups={open}
          busy={isWorking}
          language={language}
          t={t}
          onConfirm={(copies) => void merge(copies)}
          onClose={() => setOpen([])}
        />
      )}
    </section>
  );
}
