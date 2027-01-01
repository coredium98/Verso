import { useState } from "react";
import { versoBridge } from "../../bridge/client";
import type { TranslationCatalog } from "../../i18n/types";
import type { DuplicateScanGroupDTO, UILanguage } from "../../types/domain";
import { describeCopy } from "../../utils/duplicates";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { DuplicatesDialog } from "../DuplicatesDialog";
import { SfIcon } from "../SfIcons";

const MAX_GROUPS = 20;

interface DuplicateGroupsProps {
  groups: DuplicateScanGroupDTO[];
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  /** False when the photos could not go. */
  onTrash: (filePaths: string[]) => Promise<boolean>;
}

/** Copies of the same photo, with the best one marked. */
export function DuplicateGroups({
  groups,
  language,
  t,
  onQuickLook,
  onTrash,
}: DuplicateGroupsProps) {
  const [openID, setOpenID] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const open = groups.find(({ groupID }) => groupID === openID);

  const trash = async (filePaths: string[]) => {
    setIsWorking(true);
    const isDone = await onTrash(filePaths);
    setIsWorking(false);
    if (isDone) setOpenID(null);
  };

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
            <button
              type="button"
              className="btn btn-secondary overview-dup-choose"
              onClick={() => setOpenID(group.groupID)}
            >
              {t.duplicatesChooseAction}
            </button>
          </div>
        ))}
      </div>
      {open && (
        <DuplicatesDialog
          key={open.groupID}
          group={open}
          busy={isWorking}
          language={language}
          t={t}
          onConfirm={(filePaths) => void trash(filePaths)}
          onClose={() => setOpenID(null)}
        />
      )}
    </section>
  );
}
