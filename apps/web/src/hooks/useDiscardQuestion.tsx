import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { TranslationCatalog } from "../i18n/types";

/** Asks before a dialog closes with changes that would be lost. */
export function useDiscardQuestion(
  hasChanges: boolean,
  onClose: () => void,
  t: TranslationCatalog,
): { close: () => void; question: ReactNode } {
  const [isAsking, setIsAsking] = useState(false);
  return {
    close: hasChanges ? () => setIsAsking(true) : onClose,
    question: isAsking && (
      <ConfirmDialog
        title={t.discardChangesTitle}
        body={t.discardChangesBody}
        cancelLabel={t.keepEditingAction}
        confirmLabel={t.discardAction}
        onCancel={() => setIsAsking(false)}
        onConfirm={onClose}
      />
    ),
  };
}
