export interface FaceTileSource {
  id: string;
  filePath: string;
  filename: string;
  relativeFolder: string;
  visualDuplicateGroupID?: string | null;
}

export interface FaceTileDisplayGroup<T extends FaceTileSource> {
  groupKey: string;
  primary: T;
  members: T[];
  duplicateCount: number;
  isDuplicateStack: boolean;
}

/**
 * macOS Finder style middle truncation that preserves both the leading roll/event prefix
 * and the distinguishing trailing frame number / "copy" suffix plus extension.
 */
export function middleTruncateFilename(filename: string, maxChars = 19): string {
  const clean = filename.trim();
  if (clean.length <= maxChars || maxChars < 7) {
    return clean;
  }
  const tailBudget = Math.max(
    Math.min(12, maxChars - 5),
    Math.min(clean.length - 4, Math.ceil((maxChars - 1) * 0.72)),
  );
  const headBudget = Math.max(3, maxChars - 1 - tailBudget);
  const head = clean.slice(0, headBudget).trimEnd();
  const tail = clean.slice(clean.length - tailBudget).trimStart();
  return `${head}…${tail}`;
}

/**
 * Extracts the final folder segment from a relative folder path for compact tile subtitles.
 */
export function leafFolderLabel(relativeFolder: string): string {
  const normalized = relativeFolder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!normalized) return "";
  const parts = normalized.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

/**
 * Detects macOS / Windows Finder duplicate copy markers in filename or subfolder path.
 */
export function isLikelyCopyPath(filename: string, relativeFolder: string): boolean {
  const combined = `${relativeFolder}/${filename}`.toLowerCase();
  const tokens = combined.split(/[^a-z0-9]+/).filter(Boolean);
  return tokens.includes("copy") || tokens.includes("copie");
}

function folderDepth(relativeFolder: string): number {
  return relativeFolder
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment.length > 0).length;
}

function compareRepresentative(lhs: FaceTileSource, rhs: FaceTileSource): number {
  const lhsCopy = isLikelyCopyPath(lhs.filename, lhs.relativeFolder) ? 1 : 0;
  const rhsCopy = isLikelyCopyPath(rhs.filename, rhs.relativeFolder) ? 1 : 0;
  if (lhsCopy !== rhsCopy) return lhsCopy - rhsCopy;

  const lhsDepth = folderDepth(lhs.relativeFolder);
  const rhsDepth = folderDepth(rhs.relativeFolder);
  if (lhsDepth !== rhsDepth) return lhsDepth - rhsDepth;

  if (lhs.filePath.length !== rhs.filePath.length) {
    return lhs.filePath.length - rhs.filePath.length;
  }
  return lhs.filePath.localeCompare(rhs.filePath, undefined, { numeric: true });
}

/**
 * Groups visual duplicate copies (sharing the same `visualDuplicateGroupID`) into compact display stacks
 * while preserving original ordering and promoting the shallowest non-copy original as primary tile.
 */
export function buildFaceTileGroups<T extends FaceTileSource>(
  faces: readonly T[],
): FaceTileDisplayGroup<T>[] {
  const buckets = new Map<string, T[]>();
  const orderedKeys: string[] = [];

  for (const face of faces) {
    const dupId = face.visualDuplicateGroupID?.trim();
    const key = dupId ? `dup:${dupId}` : `single:${face.id}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.push(face);
    } else {
      buckets.set(key, [face]);
      orderedKeys.push(key);
    }
  }

  const groups: FaceTileDisplayGroup<T>[] = [];
  for (const groupKey of orderedKeys) {
    const rawMembers = buckets.get(groupKey) ?? [];
    const members =
      rawMembers.length > 1 ? [...rawMembers].sort(compareRepresentative) : [...rawMembers];
    const primary = members[0];
    if (!primary) continue;
    groups.push({
      groupKey,
      primary,
      members,
      duplicateCount: Math.max(0, members.length - 1),
      isDuplicateStack: members.length > 1,
    });
  }
  return groups;
}

export function countHiddenDuplicateCopies<T extends FaceTileSource>(
  groups: readonly FaceTileDisplayGroup<T>[],
): number {
  let total = 0;
  for (const group of groups) {
    total += group.duplicateCount;
  }
  return total;
}

export function formatFaceSourcePath(filename: string, relativeFolder: string): string {
  const cleanFolder = relativeFolder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return cleanFolder ? `${cleanFolder}/${filename}` : filename;
}
