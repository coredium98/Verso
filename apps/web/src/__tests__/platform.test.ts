import { describe, expect, it } from "vitest";
import { formatPrimaryShortcut, joinDisplayPath, splitPathSegments } from "../utils/platform";

describe("platform utilities", () => {
  it("formats keyboard shortcuts for macOS vs Windows", () => {
    expect(formatPrimaryShortcut("f", { platform: "macos" })).toBe("⌘F");
    expect(formatPrimaryShortcut("f", { platform: "windows" })).toBe("Ctrl+F");
    expect(formatPrimaryShortcut(",", { platform: "macos" })).toBe("⌘,");
    expect(formatPrimaryShortcut(",", { platform: "windows" })).toBe("Ctrl+,");
    expect(formatPrimaryShortcut("n", { shift: true, platform: "macos" })).toBe("⇧⌘N");
    expect(formatPrimaryShortcut("n", { shift: true, platform: "windows" })).toBe("Ctrl+Shift+N");
  });

  it("splits and joins both POSIX and Windows file paths cleanly", () => {
    expect(splitPathSegments("/Users/alice/Pictures/1984")).toEqual([
      "Users",
      "alice",
      "Pictures",
      "1984",
    ]);
    expect(splitPathSegments("C:\\Users\\alice\\Pictures\\1984")).toEqual([
      "C:",
      "Users",
      "alice",
      "Pictures",
      "1984",
    ]);

    expect(joinDisplayPath("/Volumes/Archive/Photos/", "1980s/1980 - Vacances")).toBe(
      "/Volumes/Archive/Photos/1980s/1980 - Vacances",
    );
    expect(joinDisplayPath("C:\\Users\\alice\\Photos\\", "1980s/1980 - Vacances")).toBe(
      "C:\\Users\\alice\\Photos\\1980s\\1980 - Vacances",
    );
  });
});
