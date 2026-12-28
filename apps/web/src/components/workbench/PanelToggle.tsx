import { SfIcon } from "../SfIcons";

interface PanelToggleProps {
  side: "left" | "right";
  label: string;
  isOpen: boolean;
  onToggle: () => void;
}

/** Shows or hides the sidebar or the inspector. */
export function PanelToggle({ side, label, isOpen, onToggle }: PanelToggleProps) {
  return (
    <button
      type="button"
      className={`glass-icon-btn ${isOpen ? "is-active" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={isOpen}
      onClick={onToggle}
    >
      <SfIcon name={`sidebar.${side}`} size={16} />
    </button>
  );
}
