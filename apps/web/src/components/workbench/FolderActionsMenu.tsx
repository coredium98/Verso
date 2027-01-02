import type { TranslationCatalog } from "../../i18n/types";
import type { FolderActionID, FolderRuleDTO } from "../../types/domain";
import { folderActions } from "../../utils/folderActions";
import { MenuButton } from "../MenuButton";

interface FolderActionsMenuProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  onAction: (action: FolderActionID) => void;
}

/** Everything that a person can do with the open folder. */
export function FolderActionsMenu({ rule, t, onAction }: FolderActionsMenuProps) {
  return (
    <MenuButton
      label={t.moreActionsTooltip}
      items={folderActions(rule, t).map((action) => ({
        id: action.id,
        label: action.title,
        destructive: action.isDestructive,
        onSelect: () => onAction(action.id),
      }))}
    />
  );
}
