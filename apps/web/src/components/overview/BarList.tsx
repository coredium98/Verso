import { SfIcon, type SfIconName } from "../SfIcons";

interface BarListProps<ID extends string | number> {
  icon: SfIconName;
  heading: string;
  emptyText: string;
  rows: Array<{ id: ID; label: string; count: number }>;
  /** The number of photos that fills a whole bar. */
  total: number;
  showTooltips?: boolean;
  onOpen: (id: ID) => void;
}

const MIN_WIDTH_PERCENT = 8;

/** How many photos there are for each year, place or thing to do. A click shows them. */
export function BarList<ID extends string | number>({
  icon,
  heading,
  emptyText,
  rows,
  total,
  showTooltips = false,
  onOpen,
}: BarListProps<ID>) {
  return (
    <section className="grouped-tray overview-section">
      <h3 className="studio-card-title overview-heading-with-icon">
        <SfIcon name={icon} size={16} />
        <span>{heading}</span>
      </h3>
      {rows.length === 0 ? (
        <p className="form-row-hint">{emptyText}</p>
      ) : (
        <div className="overview-bar-list">
          {rows.map(({ id, label, count }) => {
            const width = Math.max(MIN_WIDTH_PERCENT, Math.round((count / total) * 100));
            return (
              <button
                key={id}
                type="button"
                className="overview-bar-row"
                onClick={() => onOpen(id)}
              >
                <span className="overview-bar-label" title={showTooltips ? label : undefined}>
                  {label}
                </span>
                <div className="overview-bar-track">
                  <div className="overview-bar-fill" style={{ width: `${width}%` }} />
                </div>
                <span className="overview-bar-count">{count}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
