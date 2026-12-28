import type { FolderCleanups } from "../hooks/useFolderCleanups";
import type { TranslationCatalog } from "../i18n";
import type { UILanguage } from "../types/domain";
import { CapitalizeFoldersDialog } from "./CapitalizeFoldersDialog";
import { NumberExistingDialog } from "./NumberExistingDialog";
import { WhitespaceCleanupDialog } from "./WhitespaceCleanupDialog";

interface FolderCleanupDialogProps {
  cleanups: FolderCleanups;
  language: UILanguage;
  t: TranslationCatalog;
}

/** Shows what the cleanup that waits for an answer would change. */
export function FolderCleanupDialog({ cleanups, language, t }: FolderCleanupDialogProps) {
  const { pending, cancel } = cleanups;
  switch (pending?.kind) {
    case undefined:
      return null;
    case "trimSpaces":
      return (
        <WhitespaceCleanupDialog
          ruleID={pending.ruleID}
          relativeSubfolderPath={pending.relativeSubfolderPath}
          initialPreview={pending.preview}
          fromAutoOffer={pending.fromAutoOffer}
          language={language}
          t={t}
          onCancel={cancel}
          onConfirm={(kinds) => void cleanups.trimSpaces(kinds)}
        />
      );
    case "capitalizeFolders":
      return (
        <CapitalizeFoldersDialog
          preview={pending.preview}
          fromAutoOffer={pending.fromAutoOffer}
          language={language}
          t={t}
          onCancel={cancel}
          onConfirm={(syncFilenames) => void cleanups.capitalizeFolders(syncFilenames)}
        />
      );
    case "numberExisting":
      return (
        <NumberExistingDialog
          preview={pending.preview}
          fromAutoOffer={pending.fromAutoOffer}
          t={t}
          onCancel={cancel}
          onConfirm={() => void cleanups.numberExisting()}
        />
      );
  }
}
