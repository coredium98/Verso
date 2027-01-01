import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO } from "../types/domain";
import { hasPhotoCaption, hasPhotoDate, hasPhotoPlace, photoPeople } from "./photoFields";
import { buildThumbUrl, faceThumbUrl } from "./thumbUrl";
import { isTodo, todoLabel, type TodoID } from "./todo";

/** The part of a folder that was opened from its overview. */
export type FolderSlice =
  | { kind: "person"; name: string }
  | { kind: "year"; year: string }
  | { kind: "decade"; decade: number }
  | { kind: "place"; place: string }
  | { kind: "todo"; id: TodoID }
  | { kind: "geo"; label: string; filePaths: Set<string> };

export interface PersonStat {
  key: string;
  name: string;
  count: number;
  portraitUrl: string;
}

function photoYear(item: MediaMetadataDTO): string | null {
  return item.captureDateRaw?.match(/^\d{4}/)?.[0] ?? null;
}

function decadeOf(year: string): number {
  return Math.floor(Number(year) / 10) * 10;
}

/** The two most precise parts of a place. */
function placeLabel({ sublocation, city, country }: MediaMetadataDTO): string | null {
  if (sublocation) return city ? `${sublocation}, ${city}` : sublocation;
  if (city) return country ? `${city}, ${country}` : city;
  return country || null;
}

export function sliceTitle(slice: FolderSlice, t: TranslationCatalog): string {
  switch (slice.kind) {
    case "person":
      return slice.name;
    case "year":
      return slice.year;
    case "decade":
      return `${slice.decade}s`;
    case "place":
      return slice.place;
    case "todo":
      return todoLabel(slice.id, t);
    case "geo":
      return slice.label;
  }
}

export function isInSlice(
  item: MediaMetadataDTO,
  slice: FolderSlice,
  impossibleDates: Set<string>,
): boolean {
  switch (slice.kind) {
    case "person": {
      const wanted = slice.name.toLowerCase();
      return photoPeople(item).some((name) => name.toLowerCase() === wanted);
    }
    case "year":
      return photoYear(item) === slice.year;
    case "decade": {
      const year = photoYear(item);
      return year !== null && decadeOf(year) === slice.decade;
    }
    case "place":
      return placeLabel(item) === slice.place;
    case "todo":
      return isTodo(slice.id, item, impossibleDates);
    case "geo":
      return slice.filePaths.has(item.filePath);
  }
}

function countInto<K>(counts: Map<K, number>, key: K, by = 1) {
  counts.set(key, (counts.get(key) ?? 0) + by);
}

/** What a folder holds: when, where and who. */
export function computeFolderStats(items: MediaMetadataDTO[]) {
  const total = items.length;
  const yearCounts = new Map<string, number>();
  const decadeCounts = new Map<number, number>();
  const placeCounts = new Map<string, number>();
  const people = new Map<string, PersonStat & { hasFace: boolean }>();
  let dated = 0;
  let located = 0;
  let withPeople = 0;
  let withStory = 0;

  for (const item of items) {
    const year = photoYear(item);
    if (hasPhotoDate(item)) dated += 1;
    if (hasPhotoPlace(item)) located += 1;
    if (hasPhotoCaption(item)) withStory += 1;
    if (year) {
      countInto(yearCounts, year);
      countInto(decadeCounts, decadeOf(year));
    }
    const place = placeLabel(item);
    if (place) countInto(placeCounts, place);

    const names = photoPeople(item);
    if (names.length > 0) withPeople += 1;
    for (const name of names) {
      const key = name.toLowerCase();
      const face = item.faceRegions?.find((region) => region.name.trim().toLowerCase() === key);
      const known = people.get(key);
      // A face makes a better portrait than a whole photo.
      const portraitUrl =
        known && (known.hasFace || !face)
          ? known.portraitUrl
          : face
            ? faceThumbUrl(item, face, 96)
            : buildThumbUrl(item.filePath, 110, { mtime: item.modifiedAtUnixMs });
      people.set(key, {
        key,
        name: known?.name ?? name,
        count: (known?.count ?? 0) + 1,
        portraitUrl,
        hasFace: Boolean(known?.hasFace || face),
      });
    }
  }

  const share = (count: number) => ({
    count,
    percent: total > 0 ? Math.round((count / total) * 100) : 0,
  });
  const years = Array.from(yearCounts, ([year, count]) => ({ year, count })).sort((a, b) =>
    a.year.localeCompare(b.year),
  );
  const firstYear = years[0]?.year;
  const lastYear = years[years.length - 1]?.year;
  return {
    total,
    dated: share(dated),
    located: share(located),
    withPeople: share(withPeople),
    withStory: share(withStory),
    years,
    decades: Array.from(decadeCounts, ([decade, count]) => ({ decade, count })).sort(
      (a, b) => a.decade - b.decade,
    ),
    places: Array.from(placeCounts, ([place, count]) => ({ place, count })).sort(
      (a, b) => b.count - a.count || a.place.localeCompare(b.place),
    ),
    people: Array.from(people.values()).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    ),
    /** "1978 - 1985", or a single year. */
    dateRange: firstYear && firstYear !== lastYear ? `${firstYear} - ${lastYear}` : firstYear,
  };
}

export type FolderStats = ReturnType<typeof computeFolderStats>;
