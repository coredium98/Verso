import { useRef } from "react";
import { useFittingCount } from "../hooks/useFittingCount";
import type { TranslationCatalog } from "../i18n/types";
import { MenuButton } from "./MenuButton";
import { SfIcon, type SfIconName } from "./SfIcons";

export interface BarAction {
  id: string;
  /** What the button says. Without it, only the icon shows. */
  label?: string;
  /** What the action does, in full: the tooltip of the button, and its name in the menu. */
  title?: string;
  icon?: SfIconName;
  /** For a button that turns something on and off. */
  isOn?: boolean;
  isPlain?: boolean;
  isDestructive?: boolean;
  isDisabled?: boolean;
  onSelect: () => void;
}

interface ActionBarProps {
  /** The most useful first: the last ones are the first to go in the menu. */
  actions: BarAction[];
  t: TranslationCatalog;
}

const style = ({ isOn, isPlain }: BarAction) =>
  isOn ? "btn-primary" : isPlain ? "btn-quiet" : "btn-secondary";

/** Buttons that stay on one line. Those without a place wait in the "…" menu. */
export function ActionBar({ actions, t }: ActionBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const fitting = useFittingCount(barRef, actions.length);
  const waiting = actions.slice(fitting);

  return (
    <div className="action-bar">
      <div ref={barRef} className="one-line-bar is-trailing">
        {actions.map((action, index) => (
          <button
            key={action.id}
            type="button"
            className={`btn ${style(action)} studio-compact-btn ${index < fitting ? "" : "is-cut"}`}
            disabled={action.isDisabled}
            title={action.title}
            aria-label={action.label ? undefined : action.title}
            aria-pressed={action.isOn}
            onClick={action.onSelect}
          >
            {action.icon && <SfIcon name={action.icon} size={13} />}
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
            onSelect: action.isDisabled ? undefined : action.onSelect,
          }))}
        />
      )}
    </div>
  );
}
