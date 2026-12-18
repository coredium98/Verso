import { describe, expect, it } from "vitest";
import type { MediaMetadataDTO } from "../types/domain";
import { buildSmartSuggestions, filterMediaBySearch, type SearchToken } from "../utils/mediaSearch";

const sampleMedia: MediaMetadataDTO[] = [
  {
    filePath: "/photos/1984/img-1.jpg",
    filename: "img-1.jpg",
    mediaKind: "photo",
    relativeFolder: "1984 Vacances",
    fileSizeBytes: 120000,
    pixelWidth: 1600,
    pixelHeight: 1200,
    captureDateRaw: "1984:07:14 15:30:00",
    city: "Montréal",
    state: "Québec",
    country: "Canada",
    sublocation: "Vieux-Port",
    people: ["Claire", "Henri"],
    caption: "Été au port",
    faceRegions: [],
  },
  {
    filePath: "/photos/1992/img-2.jpg",
    filename: "img-2.jpg",
    mediaKind: "photo",
    relativeFolder: "1992 Noël",
    fileSizeBytes: 140000,
    pixelWidth: 1600,
    pixelHeight: 1200,
    captureDateRaw: "1992:12:25 10:00:00",
    city: "Québec",
    state: "Québec",
    country: "Canada",
    people: ["Claire"],
    caption: "Matin de Noël",
    faceRegions: [
      { id: "f1", name: "Luc", x: 0.2, y: 0.2, width: 0.2, height: 0.2, source: "manual" },
    ],
  },
  {
    filePath: "/photos/2001/img-3.jpg",
    filename: "img-3.jpg",
    mediaKind: "photo",
    relativeFolder: "2001 Paris",
    fileSizeBytes: 150000,
    pixelWidth: 1600,
    pixelHeight: 1200,
    captureDateRaw: "2001:07:03 18:00:00",
    city: "Paris",
    country: "France",
    sublocation: "Musée du Louvre",
    people: ["Henri"],
    faceRegions: [],
  },
];

describe("mediaSearch", () => {
  it("filters by person, place, year, and French/English month names", () => {
    expect(filterMediaBySearch(sampleMedia, "claire", [])).toHaveLength(2);
    expect(filterMediaBySearch(sampleMedia, "luc", [])).toHaveLength(1);
    expect(filterMediaBySearch(sampleMedia, "montreal", [])).toHaveLength(1);
    expect(filterMediaBySearch(sampleMedia, "louvre", [])).toHaveLength(1);
    expect(filterMediaBySearch(sampleMedia, "1984", [])).toHaveLength(1);
    expect(filterMediaBySearch(sampleMedia, "juillet", [])).toHaveLength(2);
    expect(filterMediaBySearch(sampleMedia, "decembre", [])).toHaveLength(1);
    expect(filterMediaBySearch(sampleMedia, "july 2001", [])).toHaveLength(1);
  });

  it("combines structured tokens and free-text terms", () => {
    const tokens: SearchToken[] = [
      { id: "person:henri", kind: "person", value: "Henri", label: "Henri" },
      { id: "month:07", kind: "month", value: "07", label: "Juillet" },
    ];
    expect(filterMediaBySearch(sampleMedia, "", tokens)).toHaveLength(2);
    expect(filterMediaBySearch(sampleMedia, "paris", tokens)).toHaveLength(1);
    expect(filterMediaBySearch(sampleMedia, "1984", tokens)).toHaveLength(1);
  });

  it("builds smart suggestions across people, places, years, and months", () => {
    const allSuggestions = buildSmartSuggestions(sampleMedia, "", [], "fr", 12);
    expect(allSuggestions.some((s) => s.kind === "person" && s.label === "Claire")).toBe(true);
    expect(allSuggestions.some((s) => s.kind === "place" && s.label === "Vieux-Port")).toBe(true);
    expect(allSuggestions.some((s) => s.kind === "year" && s.label === "1984")).toBe(true);
    expect(allSuggestions.some((s) => s.kind === "month" && s.label === "Juillet")).toBe(true);

    const filtered = buildSmartSuggestions(sampleMedia, "juil", [], "fr", 5);
    expect(filtered[0]).toMatchObject({ kind: "month", value: "07", label: "Juillet", count: 2 });
  });
});
