import type { ReactNode } from "react";
import type { TranslationCatalog } from "../../i18n/types";
import { SfIcon } from "../SfIcons";

interface SuggestionRowProps {
  t: TranslationCatalog;
  label: string;
  /** What is suggested. */
  children: ReactNode;
  acceptLabel: string;
  onAccept: () => void;
  onDismiss?: () => void;
  isPrimary?: boolean;
  disabled?: boolean;
  testID?: string;
  acceptTestID?: string;
}

/** Something the app found for an empty field, to check before it is used. */
export function SuggestionRow({
  t,
  label,
  children,
  acceptLabel,
  onAccept,
  onDismiss,
  isPrimary = false,
  disabled = false,
  testID,
  acceptTestID,
}: SuggestionRowProps) {
  return (
    <div className="studio-ai-suggestion" data-testid={testID}>
      <div className="studio-ai-suggestion-text">
        <SfIcon name="sparkles" size={13} />
        <span>
          {label} {children}
        </span>
      </div>
      <div className="studio-ai-suggestion-actions">
        <button
          type="button"
          className={`btn ${isPrimary ? "btn-primary" : "btn-secondary"} studio-compact-btn`}
          data-testid={acceptTestID}
          disabled={disabled}
          onClick={onAccept}
        >
          {acceptLabel}
        </button>
        {onDismiss && (
          <button type="button" className="btn btn-quiet studio-compact-btn" onClick={onDismiss}>
            {t.suggestionDismissAction}
          </button>
        )}
      </div>
    </div>
  );
}
