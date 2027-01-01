import type { TranslationCatalog } from "../i18n";
import type { FolderActionDTO, FolderActionID, FolderRuleDTO } from "../types/domain";

/**
 * What a person can do with a watched folder. The toolbar and the context menu of the sidebar both
 * show this list.
 */
export function folderActions(rule: FolderRuleDTO, t: TranslationCatalog): FolderActionDTO[] {
  const action = (id: FolderActionID, title: string): FolderActionDTO => ({ id, title });
  return [
    action("scan", t.scanNow),
    action("trimSpaces", `${t.trimSpacesAction}…`),
    ...(rule.targetMode === "subfolders"
      ? [action("capitalizeFolders", `${t.capitalizeFoldersAction}…`)]
      : []),
    action("numberExisting", `${t.numberExistingAction}…`),
    action("copyPath", t.copyPathAction),
    action("reveal", t.revealInFinder),
    action("togglePause", rule.isEnabled ? t.pauseRuleAction : t.resumeRuleAction),
    { id: "remove", title: `${t.removeFolder}…`, isDestructive: true },
  ];
}

/** The text at the end of the row of a watched folder. */
export function folderDetail(rule: FolderRuleDTO, t: TranslationCatalog): string {
  if (!rule.isEnabled) return t.ruleDisabled;
  return rule.targetMode === "subfolders"
    ? String(rule.discoveredSubfolders.length)
    : rule.directNextSequencePreview;
}
