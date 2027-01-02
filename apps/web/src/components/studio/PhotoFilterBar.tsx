import { useRef } from "react";
import { useFittingCount } from "../../hooks/useFittingCount";
import { grouped } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { PhotoFilterID } from "../../types/domain";

interface PhotoFilterBarProps {
  filters: Array<{ id: PhotoFilterID; label: string; count: number }>;
  value: PhotoFilterID;
  t: TranslationCatalog;
  onChange: (filter: PhotoFilterID) => void;
}

/** One button for each filter, or a single list where they do not all have a place. */
export function PhotoFilterBar({ filters, value, t, onChange }: PhotoFilterBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const isCramped = useFittingCount(barRef, filters.length) < filters.length;

  return (
    <div className="photo-filters">
      <div ref={barRef} className="one-line-bar">
        {filters.map(({ id, label, count }) => (
          <button
            key={id}
            type="button"
            className={`studio-filter-pill ${value === id ? "is-active" : ""} ${isCramped ? "is-cut" : ""}`}
            onClick={() => onChange(id)}
          >
            <span>{label}</span>
            <span className="studio-filter-count">{grouped(count)}</span>
          </button>
        ))}
      </div>
      {isCramped && (
        <select
          className="select-field"
          aria-label={t.photoFilterLabel}
          title={t.photoFilterLabel}
          value={value}
          onChange={(event) => {
            const chosen = filters.find(({ id }) => id === event.target.value);
            if (chosen) onChange(chosen.id);
          }}
        >
          {filters.map(({ id, label, count }) => (
            <option key={id} value={id}>
              {label} ({grouped(count)})
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
