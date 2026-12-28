export type DesktopPlatform = "macos" | "windows" | "linux";

export function detectDesktopPlatform(userAgentOverride?: string): DesktopPlatform {
  if (typeof userAgentOverride === "string") {
    const ua = userAgentOverride.toLowerCase();
    if (ua.includes("mac") || ua.includes("darwin")) return "macos";
    if (/\bwin(?:dows|32|64|nt)\b/.test(ua)) return "windows";
    return "linux";
  }
  if (typeof navigator === "undefined") return "macos";
  const ua = `${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`.toLowerCase();
  if (ua.includes("mac") || ua.includes("darwin")) return "macos";
  if (/\bwin(?:dows|32|64|nt)\b/.test(ua)) return "windows";
  return "linux";
}

/** Contacts, dictation, HEIC export and folder permissions come from macOS. */
export function hasAppleServices(): boolean {
  return detectDesktopPlatform() !== "windows";
}

/** The Mac app draws the toolbar and the sidebar itself, and its menus own the shortcuts with Command. */
export function hasNativeToolbar(): boolean {
  return typeof window !== "undefined" && Boolean(window.webkit?.messageHandlers?.verso);
}

export function applyPlatformAttributes(): DesktopPlatform {
  const platform = detectDesktopPlatform();
  if (typeof document !== "undefined") {
    document.documentElement.dataset.platform = platform;
    if (hasNativeToolbar()) document.documentElement.dataset.nativeToolbar = "true";
  }
  return platform;
}

export function formatPrimaryShortcut(
  key: string,
  options?: { shift?: boolean; platform?: DesktopPlatform },
): string {
  const platform = options?.platform ?? detectDesktopPlatform();
  const upperKey = key.toUpperCase();
  if (platform === "macos") {
    return options?.shift ? `⇧⌘${upperKey}` : `⌘${upperKey}`;
  }
  return options?.shift ? `Ctrl+Shift+${upperKey}` : `Ctrl+${upperKey}`;
}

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
