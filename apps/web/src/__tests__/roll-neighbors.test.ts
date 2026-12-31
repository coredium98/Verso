import { describe, expect, it } from "vitest";
import type { MediaMetadataDTO } from "../types/domain";
import { computeRollNeighborSuggestions } from "../utils/rollNeighbors";

describe("Suggestions from the neighbors of a photo in its roll", () => {
  const items: MediaMetadataDTO[] = [
    {
      filePath: "/archive/1995/596295-001.tif",
      filename: "596295-001.tif",
      mediaKind: "photo",
      fileSizeBytes: 70_000_000,
      relativeFolder: "1995 - Ete",
      captureDateRaw: "1995:07:30 12:00:00",
      sublocation: "Village Vacances Valcartier",
      city: "Valcartier",
      country: "Canada",
      gps: { latitude: 46.941, longitude: -71.468 },
    },
    {
      filePath: "/archive/1995/596295-002.tif",
      filename: "596295-002.tif",
      mediaKind: "photo",
      fileSizeBytes: 70_000_000,
      relativeFolder: "1995 - Ete",
      captureDateRaw: null,
    },
    {
      filePath: "/archive/1995/596295-004.tif",
      filename: "596295-004.tif",
      mediaKind: "photo",
      fileSizeBytes: 68_000_000,
      relativeFolder: "1995 - Ete",
      captureDateRaw: null,
    },
  ];

  it("suggests verifiable date and place from neighboring roll photos strictly for missing fields", () => {
    const missingNeighbor = items[1];
    if (!missingNeighbor) throw new Error("Missing fixture");
    const suggestions = computeRollNeighborSuggestions([missingNeighbor], items);
    expect(suggestions.neighborDateISO).toBe("1995-07-30");
    expect(suggestions.neighborPlaceText).toContain("Valcartier");
    expect(suggestions.neighborPlace?.latitude).toBeCloseTo(46.941, 2);
  });
});
