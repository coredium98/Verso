import type { TranslationCatalog } from "../../i18n/types";
import type { FolderStats } from "../../utils/folderStats";
import { todoLabel, type TodoID } from "../../utils/todo";

interface StatCardsProps {
  stats: FolderStats;
  /** The photos are still being read: what is missing is not known yet. */
  streamingMetadata: boolean;
  t: TranslationCatalog;
  onOpen: (missing: TodoID) => void;
}

/** How many photos have a date, a place, people and a story. A click shows those that have none. */
export function StatCards({ stats, streamingMetadata, t, onOpen }: StatCardsProps) {
  const cards: Array<{ id: TodoID; label: string; count: number; percent: number }> = [
    { id: "missingDate", label: t.overviewDatedLabel, ...stats.dated },
    { id: "missingPlace", label: t.overviewLocatedLabel, ...stats.located },
    { id: "missingPeople", label: t.overviewPeopleLabel, ...stats.withPeople },
    { id: "missingStory", label: t.overviewStoryLabel, ...stats.withStory },
  ];
  return (
    <div className="overview-kpi-grid">
      {cards.map(({ id, label, count, percent }) => {
        const missing = stats.total - count;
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
                ? `${count}/${stats.total}`
                : `${todoLabel(id, t)} : ${missing}`}
            </span>
          </button>
        );
      })}
    </div>
  );
}
