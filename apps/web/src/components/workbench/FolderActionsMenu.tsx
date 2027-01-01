import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import type { TranslationCatalog } from "../../i18n/types";
import type { FolderActionID, FolderRuleDTO } from "../../types/domain";
import { folderActions } from "../../utils/folderActions";
import { ContextMenu } from "../ContextMenu";
import { SfIcon } from "../SfIcons";

interface FolderActionsMenuProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  onAction: (action: FolderActionID) => void;
}

const GAP_UNDER_BUTTON = 4;

/** The "…" button and its menu. */
export function FolderActionsMenu({ rule, t, onAction }: FolderActionsMenuProps) {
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
        aria-label={t.moreActionsTooltip}
        title={t.moreActionsTooltip}
        onClick={(event) => setOpener(opener ? null : event.currentTarget)}
      >
        <SfIcon name="ellipsis" size={15} />
      </button>
      {opener &&
        place &&
        // Outside the toolbar, which would cut a menu wider than the pane.
        createPortal(
          <ContextMenu
            x={place.left}
            y={place.bottom + GAP_UNDER_BUTTON}
            opener={opener}
            items={folderActions(rule, t).map((action) => ({
              id: action.id,
              label: action.title,
              destructive: action.isDestructive,
              onSelect: () => onAction(action.id),
            }))}
            onClose={close}
          />,
          document.body,
        )}
    </>
  );
}
