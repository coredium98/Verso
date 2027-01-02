import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { FolderSummaryDTO } from "../../types/domain";
import { SfIcon } from "../SfIcons";

const MIN_HEIGHT_PERCENT = 18;

interface DecadeTimelineProps {
  decades: FolderSummaryDTO["decades"];
  t: TranslationCatalog;
  onOpen: (decade: number) => void;
}

export function DecadeTimeline({ decades, t, onOpen }: DecadeTimelineProps) {
  if (decades.length === 0) return null;
  const highest = Math.max(...decades.map(({ photoCount }) => photoCount));
  return (
    <section className="grouped-tray overview-section" data-testid="overview-decade-timeline">
      <h3 className="studio-card-title overview-heading-with-icon">
        <SfIcon name="calendar" size={16} />
        <span>{t.overviewDecadesHeading}</span>
      </h3>
      <div className="overview-decade-strip">
        {decades.map(({ year: decade, photoCount }) => {
          const height = Math.max(MIN_HEIGHT_PERCENT, Math.round((photoCount / highest) * 100));
          return (
            <button
              key={decade}
              type="button"
              className="overview-decade-col"
              data-testid={`decade-pill-${decade}`}
              onClick={() => onOpen(decade)}
            >
              <span className="overview-decade-count">{photoCount}</span>
              <div className="overview-decade-bar-wrap">
                <div className="overview-decade-bar" style={{ height: `${height}%` }} />
              </div>
              <span className="overview-decade-label">{fill(t.decadeLabel, { year: decade })}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
