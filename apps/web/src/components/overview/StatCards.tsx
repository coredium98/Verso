import type { TranslationCatalog } from "../../i18n/types";
import type { FolderStats } from "../../utils/folderStats";

interface StatCardsProps {
  stats: FolderStats;
  t: TranslationCatalog;
}

/** How many photos there are, and how many are dated, located and named. */
export function StatCards({ stats, t }: StatCardsProps) {
  const cards = [
    { label: t.overviewDatedLabel, ...stats.dated },
    { label: t.overviewLocatedLabel, ...stats.located },
    { label: t.overviewPeopleLabel, ...stats.withPeople },
  ];
  return (
    <div className="overview-kpi-grid">
      <div className="grouped-tray overview-kpi-card">
        <span className="overview-kpi-label">{t.overviewPhotosTotal}</span>
        <strong className="overview-kpi-value">{stats.total}</strong>
        <span className="form-row-hint">{stats.dateRange ?? t.studioNoDateBadge}</span>
      </div>
      {cards.map(({ label, count, percent }) => (
        <div key={label} className="grouped-tray overview-kpi-card">
          <span className="overview-kpi-label">{label}</span>
          <strong className="overview-kpi-value">{percent}%</strong>
          <div className="overview-progress">
            <div className="overview-progress-fill" style={{ width: `${percent}%` }} />
          </div>
          <span className="form-row-hint">
            {count}/{stats.total}
          </span>
        </div>
      ))}
    </div>
  );
}
