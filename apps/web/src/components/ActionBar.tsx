import { useRef } from "react";
import { useFittingCount } from "../hooks/useFittingCount";
import type { TranslationCatalog } from "../i18n/types";
import { MenuButton } from "./MenuButton";
import { SfIcon, type SfIconName } from "./SfIcons";

export interface BarAction {
  id: string;
  /** What the button says. Without it, only the icon shows: most actions have a known one. */
  label?: string;
  /** What the action does, in full: the tooltip of the button, and its name in the menu. */
  title?: string;
  icon?: SfIconName;
  /** For a button that turns something on and off. */
  isOn?: boolean;
  isPlain?: boolean;
  isDestructive?: boolean;
  isDisabled?: boolean;
  /** With the Alt key, a button can do the opposite. */
  onSelect: (event?: { altKey: boolean }) => void;
}

interface ActionBarProps {
  /** The most useful first: the last ones are the first to go in the menu. */
  actions: BarAction[];
  t: TranslationCatalog;
  isLeading?: boolean;
}

function style({ label, isOn, isPlain }: BarAction) {
  if (!label) return `glass-icon-btn bar-icon-btn ${isOn ? "is-active" : ""}`;
  const look = isOn ? "btn-primary" : isPlain ? "btn-quiet" : "btn-secondary";
  return `btn ${look} studio-compact-btn`;
}

/** Buttons that stay on one line. Those without a place wait in the "…" menu. */
export function ActionBar({ actions, t, isLeading = false }: ActionBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const fitting = useFittingCount(barRef, actions.length);
  const waiting = actions.slice(fitting);

  return (
    <div className="action-bar">
      <div ref={barRef} className={`one-line-bar ${isLeading ? "" : "is-trailing"}`}>
        {actions.map((action, index) => (
          <button
            key={action.id}
            type="button"
            className={`${style(action)} ${index < fitting ? "" : "is-cut"}`}
            disabled={action.isDisabled}
            title={action.title}
            aria-label={action.label ? undefined : action.title}
            aria-pressed={action.isOn}
            onClick={action.onSelect}
          >
            {action.icon && <SfIcon name={action.icon} size={action.label ? 13 : 17} />}
            {action.label && <span>{action.label}</span>}
          </button>
        ))}
      </div>
      {waiting.length > 0 && (
        <MenuButton
          label={t.moreActions}
          items={waiting.map((action) => ({
            id: action.id,
            label: action.title ?? action.label,
            destructive: action.isDestructive,
            onSelect: action.isDisabled ? undefined : () => action.onSelect(),
          }))}
        />
      )}
    </div>
  );
}
