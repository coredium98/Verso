import { useEffect, useRef, useState } from "react";
import type { TranslationCatalog } from "../../i18n/types";
import type { FolderActionID, FolderRuleDTO } from "../../types/domain";
import { folderActions } from "../../utils/windowState";
import { SfIcon } from "../SfIcons";

interface FolderActionsMenuProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  onAction: (action: FolderActionID) => void;
}

/** The "…" button and its menu. */
export function FolderActionsMenu({ rule, t, onAction }: FolderActionsMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = (event: MouseEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("mousedown", closeOutside);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("mousedown", closeOutside);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [isOpen]);

  return (
    <div className="toolbar-menu-anchor" ref={anchorRef}>
      <button
        type="button"
        className={`glass-icon-btn ${isOpen ? "is-active" : ""}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={t.moreActionsTooltip}
        title={t.moreActionsTooltip}
        onClick={() => setIsOpen(!isOpen)}
      >
        <SfIcon name="ellipsis" size={15} />
      </button>
      {isOpen && (
        <div className="toolbar-popover-menu" role="menu">
          {folderActions(rule, t).map((action) => (
            <button
              key={action.id}
              type="button"
              role="menuitem"
              className={`context-menu-item ${action.isDestructive ? "is-destructive" : ""}`}
              onClick={() => {
                setIsOpen(false);
                onAction(action.id);
              }}
            >
              {action.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
