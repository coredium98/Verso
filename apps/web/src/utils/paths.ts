/** Splits POSIX (`/Users/alice/Photos`) or Windows (`C:\Users\alice\Photos`) paths cleanly. */
export function splitPathSegments(rawPath: string): string[] {
  return rawPath.split(/[/\\]+/).filter(Boolean);
}

/** Joins a base directory path and a relative subpath using the base path's native separator (`\` on Windows, `/` on POSIX). */
export function joinDisplayPath(basePath: string, relativePath: string): string {
  const cleanRel = relativePath.replace(/^[/\\]+|[/\\]+$/g, "");
  if (!cleanRel) return basePath;
  const isWindowsPath = /^[a-zA-Z]:\\|^\\\\/.test(basePath) || basePath.includes("\\");
  const sep = isWindowsPath ? "\\" : "/";
  const cleanBase = basePath.replace(/[/\\]+$/, "");
  const normalizedRel = cleanRel.replace(/[/\\]+/g, sep);
  return `${cleanBase}${sep}${normalizedRel}`;
}
