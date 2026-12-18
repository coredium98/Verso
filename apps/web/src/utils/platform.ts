export type DesktopPlatform = "macos" | "windows" | "linux";

export function detectDesktopPlatform(): DesktopPlatform {
  if (typeof navigator === "undefined") return "macos";
  const ua = `${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`.toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac")) return "macos";
  return "linux";
}

export function applyPlatformAttributes(): DesktopPlatform {
  const platform = detectDesktopPlatform();
  if (typeof document !== "undefined") {
    document.documentElement.dataset.platform = platform;
  }
  return platform;
}

export function formatPrimaryShortcut(key: string, platform = detectDesktopPlatform()): string {
  return platform === "macos" ? `⌘${key.toUpperCase()}` : `Ctrl+${key.toUpperCase()}`;
}
