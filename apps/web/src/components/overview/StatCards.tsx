import type { TranslationCatalog } from "../../i18n/types";
import type { FolderSummaryDTO, PhotoGap, UILanguage } from "../../types/domain";
import { gapLabel } from "../../utils/folderSlice";
import { formatPercent } from "../../utils/format";

interface StatCardsProps {
  summary: FolderSummaryDTO;
  /** The photos are still being read: what is missing is not known yet. */
  streamingMetadata: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onOpen: (missing: PhotoGap) => void;
}

/** How many photos have a date, a place, people and a story. A click shows those that have none. */
export function StatCards({ summary, streamingMetadata, language, t, onOpen }: StatCardsProps) {
  const { photoCount } = summary;
  const cards: Array<{ id: PhotoGap; label: string; count: number }> = [
    { id: "missingDate", label: t.studioFieldDate, count: summary.withDate },
    { id: "missingPlace", label: t.studioFieldPlace, count: summary.withPlace },
    { id: "missingPeople", label: t.studioFieldPeople, count: summary.withPeople },
    { id: "missingStory", label: t.studioFieldStory, count: summary.withStory },
  ];
  return (
    <div className="overview-kpi-grid">
      {cards.map(({ id, label, count }) => {
        const missing = photoCount - count;
        // Rounded down: 100% means that none is missing.
        const percent = photoCount > 0 ? Math.floor((count / photoCount) * 100) : 0;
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
            <strong className="overview-kpi-value">{formatPercent(percent, language)}</strong>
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
