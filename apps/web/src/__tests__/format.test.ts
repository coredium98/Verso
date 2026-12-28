import { describe, expect, it } from "vitest";
import { formatBytes } from "../utils/format";

describe("formatBytes", () => {
  it("writes sizes as each language does", () => {
    const size = 3.5 * 1024 * 1024;
    expect(formatBytes(size, "en")).toBe("3.5 MB");
    expect(formatBytes(size, "fr")).toBe("3,5 Mo");
    expect(formatBytes(2 * 1024 ** 3, "fr")).toBe("2,0 Go");
  });

  it("never shows a file that has content as empty", () => {
    expect(formatBytes(1, "en")).toBe("1 KB");
    expect(formatBytes(0, "en")).toBe("0 KB");
    expect(formatBytes(Number.NaN, "en")).toBe("0 KB");
  });
});
