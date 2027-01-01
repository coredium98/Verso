import type { TranslationCatalog } from "../i18n";
import type { AccentColor } from "../types/domain";
import { shownAccent } from "../utils/preferences";

interface AccentColorPickerProps {
  t: TranslationCatalog;
  color: AccentColor;
  onChange: (color: AccentColor) => void;
}

/** A row of discs, with the name of the chosen colour. The arrow keys change the choice. */
export function AccentColorPicker({ t, color, onChange }: AccentColorPickerProps) {
  const chosen = shownAccent(color);
  const choices = [
    { id: "blue", name: t.accentBlue },
    { id: "purple", name: t.accentPurple },
    { id: "pink", name: t.accentPink },
    { id: "red", name: t.accentRed },
    { id: "orange", name: t.accentOrange },
    { id: "yellow", name: t.accentYellow },
    { id: "green", name: t.accentGreen },
    { id: "graphite", name: t.accentGraphite },
  ] as const;

  return (
    <div className="settings-row">
      <span className="settings-row-label" id="accent-color-label">
        {t.accentColorLabel}
      </span>
      <div className="accent-picker" role="radiogroup" aria-labelledby="accent-color-label">
        {choices.map(({ id, name }) => (
          <label key={id} className="accent-choice" title={name}>
            <input
              type="radio"
              name="accent-color"
              className="accent-disc"
              data-accent={id}
              aria-label={name}
              checked={id === chosen}
              onChange={() => onChange(id)}
            />
            {id === chosen && <span className="accent-name">{name}</span>}
          </label>
        ))}
      </div>
    </div>
  );
}
