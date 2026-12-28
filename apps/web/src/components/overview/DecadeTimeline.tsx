import type { TranslationCatalog } from "../../i18n/types";
import type { FolderStats } from "../../utils/folderStats";
import { SfIcon } from "../SfIcons";

const MIN_HEIGHT_PERCENT = 18;

interface DecadeTimelineProps {
  decades: FolderStats["decades"];
  t: TranslationCatalog;
  onOpen: (decade: number) => void;
}

export function DecadeTimeline({ decades, t, onOpen }: DecadeTimelineProps) {
  if (decades.length === 0) return null;
  const highest = Math.max(...decades.map(({ count }) => count));
  return (
    <section className="grouped-tray overview-section" data-testid="overview-decade-timeline">
      <h3 className="studio-card-title overview-heading-with-icon">
        <SfIcon name="calendar" size={16} />
        <span>{t.overviewDecadesHeading}</span>
      </h3>
      <div className="overview-decade-strip">
        {decades.map(({ decade, count }) => {
          const height = Math.max(MIN_HEIGHT_PERCENT, Math.round((count / highest) * 100));
          return (
            <button
              key={decade}
              type="button"
              className="overview-decade-col"
              data-testid={`decade-pill-${decade}`}
              onClick={() => onOpen(decade)}
            >
              <span className="overview-decade-count">{count}</span>
              <div className="overview-decade-bar-wrap">
                <div className="overview-decade-bar" style={{ height: `${height}%` }} />
              </div>
              <span className="overview-decade-label">{decade}s</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
