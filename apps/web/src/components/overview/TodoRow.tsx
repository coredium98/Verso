import type { ReactNode } from "react";
import type { TranslationCatalog } from "../../i18n/types";
import { SfIcon, type SfIconName } from "../SfIcons";
import type { TodoRowID } from "../../utils/todoRows";

export interface TodoRowContent {
  icon: SfIconName;
  title: string;
  detail: string;
  /** A photo or a face of this row. */
  imageUrl?: string;
  actionLabel: string;
  /** What the button starts, besides opening the row. */
  onOpen?: () => void;
  /** The tool of this row. Without one, the button does everything. */
  panel: ReactNode;
}

interface TodoRowProps {
  id: TodoRowID;
  row: TodoRowContent;
  isOpen: boolean;
  t: TranslationCatalog;
  onToggle: () => void;
}

/** One thing to do: what it is, and the tool that opens under it. */
export function TodoRow({ id, row, isOpen, t, onToggle }: TodoRowProps) {
  const { icon, title, detail, imageUrl, actionLabel, onOpen, panel } = row;
  const panelID = `todo-panel-${id}`;
  return (
    <li className="todo-row" data-testid={`todo-row-${id}`}>
      <div className="todo-row-line">
        <span className="todo-row-image">
          {imageUrl ? (
            <img src={imageUrl} alt="" loading="lazy" />
          ) : (
            <SfIcon name={icon} size={18} />
          )}
        </span>
        <div className="todo-row-text">
          <strong>{title}</strong>
          <span className="form-row-hint">{detail}</span>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          aria-label={`${isOpen ? t.closeAction : actionLabel} : ${title}`}
          aria-expanded={panel ? isOpen : undefined}
          aria-controls={panel && isOpen ? panelID : undefined}
          onClick={() => {
            onToggle();
            if (!isOpen) onOpen?.();
          }}
        >
          {isOpen ? t.closeAction : actionLabel}
        </button>
      </div>
      {isOpen && panel && (
        <div id={panelID} className="todo-row-panel">
          {panel}
        </div>
      )}
    </li>
  );
}
