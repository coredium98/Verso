import { describe, expect, it } from "vitest";
import { compareSemver, parseSemver } from "../utils/updateChecker";

describe("updateChecker", () => {
  it("parses standard and v-prefixed semver tags", () => {
    expect(parseSemver("v0.2.0")).toEqual([0, 2, 0]);
    expect(parseSemver("1.4.2")).toEqual([1, 4, 2]);
    expect(parseSemver("2.0-beta.1")).toEqual([2, 0, 0]);
    expect(parseSemver("invalid")).toBeNull();
  });

  it("compares current vs latest versions accurately", () => {
    expect(compareSemver("0.2.0", "0.3.0")).toBeGreaterThan(0);
    expect(compareSemver("0.2.0", "v1.0.0")).toBeGreaterThan(0);
    expect(compareSemver("0.2.0", "0.2.0")).toBe(0);
    expect(compareSemver("0.3.0", "0.2.9")).toBeLessThan(0);
  });
});
