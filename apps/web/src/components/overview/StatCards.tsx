import type { TranslationCatalog } from "../../i18n/types";
import type { FolderSummaryDTO, PhotoGap } from "../../types/domain";
import { gapLabel } from "../../utils/folderSlice";

interface StatCardsProps {
  summary: FolderSummaryDTO;
  /** The photos are still being read: what is missing is not known yet. */
  streamingMetadata: boolean;
  t: TranslationCatalog;
  onOpen: (missing: PhotoGap) => void;
}

/** How many photos have a date, a place, people and a story. A click shows those that have none. */
export function StatCards({ summary, streamingMetadata, t, onOpen }: StatCardsProps) {
  const { photoCount } = summary;
  const cards: Array<{ id: PhotoGap; label: string; count: number }> = [
    { id: "missingDate", label: t.overviewDatedLabel, count: summary.withDate },
    { id: "missingPlace", label: t.overviewLocatedLabel, count: summary.withPlace },
    { id: "missingPeople", label: t.overviewPeopleLabel, count: summary.withPeople },
    { id: "missingStory", label: t.overviewStoryLabel, count: summary.withStory },
  ];
  return (
    <div className="overview-kpi-grid">
      {cards.map(({ id, label, count }) => {
        const missing = photoCount - count;
        const percent = photoCount > 0 ? Math.round((count / photoCount) * 100) : 0;
        return (
          <button
            key={id}
            type="button"
            className="grouped-tray overview-kpi-card"
            data-testid={`stat-${id}`}
            disabled={streamingMetadata || missing === 0}
            onClick={() => onOpen(id)}
          >
            <span className="overview-kpi-label">{label}</span>
            <strong className="overview-kpi-value">{percent}%</strong>
            <span className="overview-progress">
              <span className="overview-progress-fill" style={{ width: `${percent}%` }} />
            </span>
            <span className="form-row-hint">
              {streamingMetadata || missing === 0
                ? `${count}/${photoCount}`
                : `${gapLabel(id, t)} : ${missing}`}
            </span>
          </button>
        );
      })}
    </div>
  );
}
