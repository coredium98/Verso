import type { TranslationCatalog } from "../i18n";
import type {
  FolderActionDTO,
  FolderActionID,
  FolderRuleDTO,
  SidebarFolderDTO,
} from "../types/domain";
import { buildSubfolderTree, type SubfolderTreeNode } from "./folderTree";
import { joinDisplayPath, splitPathSegments } from "./platform";

/**
 * What a person can do with a watched folder. The toolbar, the context menu of the sidebar and the
 * menus of macOS all show this list.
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

/** Identifies a row of the native sidebar. */
export function sidebarFolderID(ruleID: string, relativePath: string | null): string {
  return relativePath ? `${ruleID}/${relativePath}` : ruleID;
}

/** The text at the end of the row of a watched folder. */
export function folderDetail(rule: FolderRuleDTO, t: TranslationCatalog): string {
  if (!rule.isEnabled) return t.ruleDisabled;
  return rule.targetMode === "subfolders"
    ? String(rule.discoveredSubfolders.length)
    : rule.directNextSequencePreview;
}

export function sidebarFolders(rules: FolderRuleDTO[], t: TranslationCatalog): SidebarFolderDTO[] {
  return rules.map((rule) => {
    const subfolder = (node: SubfolderTreeNode): SidebarFolderDTO => ({
      id: sidebarFolderID(rule.id, node.relativePath),
      ruleID: rule.id,
      relativePath: node.relativePath,
      name: node.name,
      detail: node.mediaFileCount > 0 ? String(node.mediaFileCount) : "",
      isPaused: false,
      actions: [],
      children: node.children.map(subfolder),
    });
    return {
      id: sidebarFolderID(rule.id, null),
      ruleID: rule.id,
      relativePath: null,
      name: rule.folderName,
      detail: folderDetail(rule, t),
      isPaused: !rule.isEnabled,
      actions: folderActions(rule, t),
      children: buildSubfolderTree(rule.discoveredSubfolders).map(subfolder),
    };
  });
}

/** The end of the path of what is open, and the next number of a folder that holds photos itself. */
export function windowSubtitle(
  rule: FolderRuleDTO,
  relativePath: string | null,
  t: TranslationCatalog,
): string {
  const path = relativePath ? joinDisplayPath(rule.folderPath, relativePath) : rule.folderPath;
  const shownPath = splitPathSegments(path).slice(-4).join(" / ");
  return rule.targetMode === "directFolder"
    ? `${shownPath} · ${t.nextStampLabel} : ${rule.directNextSequencePreview}`
    : shownPath;
}
