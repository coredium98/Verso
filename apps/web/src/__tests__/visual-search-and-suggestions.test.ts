import { describe, expect, it } from "vitest";
import type { MediaMetadataDTO, PhotoScanInsightDTO } from "../types/domain";
import { filterMediaBySearch } from "../utils/mediaSearch";
import { computeRollNeighborSuggestions } from "../utils/visualConcepts";

describe("Bilingual visual scene search and verifiable roll neighbor suggestions", () => {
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

  const insights: Record<string, PhotoScanInsightDTO> = {
    "/archive/1995/596295-001.tif": {
      filePath: "/archive/1995/596295-001.tif",
      suggestedRotationDeg: 0,
      sceneTags: ["outdoor", "park", "playground", "slide_toy"],
    },
    "/archive/1995/596295-004.tif": {
      filePath: "/archive/1995/596295-004.tif",
      suggestedDateISO: "1995-07-30",
      suggestedDateRaw: "30 7 '95",
      suggestedStoryText: "Souvenir avec Papa sur le banc",
      suggestedRotationDeg: 0,
      sceneTags: ["outdoor", "beach", "umbrella", "people"],
    },
  };

  it("finds untagged .tif scans via French and English natural-language visual concepts and OCR text", () => {
    const beachResults = filterMediaBySearch(items, "plage parasol", [], insights);
    expect(beachResults.map((i) => i.filename)).toEqual(["596295-004.tif"]);

    const slideResults = filterMediaBySearch(items, "glissade", [], insights);
    expect(slideResults.map((i) => i.filename)).toEqual(["596295-001.tif"]);

    const ocrStoryResults = filterMediaBySearch(items, "banc", [], insights);
    expect(ocrStoryResults.map((i) => i.filename)).toEqual(["596295-004.tif"]);
  });

  it("suggests verifiable date and place from neighboring roll photos strictly for missing fields", () => {
    const missingNeighbor = items[1];
    if (!missingNeighbor) throw new Error("Missing fixture");
    const suggestions = computeRollNeighborSuggestions([missingNeighbor], items);
    expect(suggestions.neighborDateISO).toBe("1995-07-30");
    expect(suggestions.neighborPlaceText).toContain("Valcartier");
    expect(suggestions.neighborPlace?.latitude).toBeCloseTo(46.941, 2);
  });
});
