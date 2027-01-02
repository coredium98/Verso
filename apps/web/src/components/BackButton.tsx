import { SfIcon } from "./SfIcons";

interface BackButtonProps {
  /** Where it goes back to. */
  label: string;
  onClick: () => void;
}

/** Leaves what is open. The arrow is known everywhere, so its words are in the help tag. */
export function BackButton({ label, onClick }: BackButtonProps) {
  return (
    <button
      type="button"
      className="glass-icon-btn bar-icon-btn"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <SfIcon name="chevron.left" size={18} />
    </button>
  );
}
