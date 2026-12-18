import type { TranslationCatalog } from "../i18n/types";
import { SfIcon, type SfIconName } from "./SfIcons";

export type FinderViewMode = "icons" | "list" | "columns" | "gallery";

interface FinderViewSwitcherProps {
  value: FinderViewMode;
  onChange: (next: FinderViewMode) => void;
  t: TranslationCatalog;
}

const VIEW_OPTIONS: Array<{
  id: FinderViewMode;
  icon: SfIconName;
  labelKey: "viewModeIcons" | "viewModeList" | "viewModeColumns" | "viewModeGallery";
}> = [
  { id: "icons", icon: "square.grid.2x2", labelKey: "viewModeIcons" },
  { id: "list", icon: "list.bullet", labelKey: "viewModeList" },
  { id: "columns", icon: "rectangle.split.3x1", labelKey: "viewModeColumns" },
  { id: "gallery", icon: "squares.below.rectangle", labelKey: "viewModeGallery" },
];

export function FinderViewSwitcher({ value, onChange, t }: FinderViewSwitcherProps) {
  const activeIndex = VIEW_OPTIONS.findIndex((o) => o.id === value);

  return (
    <div className="finder-view-pill" role="radiogroup" aria-label={t.viewModeAriaLabel}>
      {VIEW_OPTIONS.map((opt, idx) => {
        const isActive = opt.id === value;
        const showDividerBefore = idx > 0 && idx !== activeIndex && idx - 1 !== activeIndex;
        const label = t[opt.labelKey];
        return (
          <div key={opt.id} className="finder-view-segment-wrap">
            {showDividerBefore && <span className="finder-view-sep" aria-hidden="true" />}
            <button
              type="button"
              role="radio"
              aria-checked={isActive}
              aria-label={label}
              title={label}
              className={`finder-view-btn ${isActive ? "is-active" : ""}`}
              onClick={() => onChange(opt.id)}
            >
              <SfIcon name={opt.icon} size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
