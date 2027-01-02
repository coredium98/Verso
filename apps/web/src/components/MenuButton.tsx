import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { ContextMenu, type ContextMenuEntry } from "./ContextMenu";
import { SfIcon } from "./SfIcons";

interface MenuButtonProps {
  label: string;
  items: ContextMenuEntry[];
}

const GAP_UNDER_BUTTON = 4;

/** The "…" button and its menu. */
export function MenuButton({ label, items }: MenuButtonProps) {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setOpener(null), []);
  const place = opener?.getBoundingClientRect();

  return (
    <>
      <button
        type="button"
        className={`glass-icon-btn ${opener ? "is-active" : ""}`}
        aria-haspopup="menu"
        aria-expanded={opener !== null}
        aria-label={label}
        title={label}
        onClick={(event) => setOpener(opener ? null : event.currentTarget)}
      >
        <SfIcon name="ellipsis" size={15} />
      </button>
      {opener &&
        place &&
        // Outside the bar, which would cut a menu wider than the pane.
        createPortal(
          <ContextMenu
            x={place.left}
            y={place.bottom + GAP_UNDER_BUTTON}
            opener={opener}
            items={items}
            onClose={close}
          />,
          document.body,
        )}
    </>
  );
}
