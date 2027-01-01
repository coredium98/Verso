/**
 * Shortens a name in its middle, in a way that preserves both the leading roll/event prefix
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

export function formatFaceSourcePath(filename: string, relativeFolder: string): string {
  const cleanFolder = relativeFolder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return cleanFolder ? `${cleanFolder}/${filename}` : filename;
}
