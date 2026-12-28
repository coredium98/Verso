import type { MediaMetadataDTO } from "../types/domain";
import { photoRating } from "./rating";

export const PHOTO_SORTS = ["name", "oldest", "newest", "modified", "rating"] as const;
export type PhotoSort = (typeof PHOTO_SORTS)[number];

export function isPhotoSort(value: string | null): value is PhotoSort {
  return PHOTO_SORTS.some((sort) => sort === value);
}

/** `1978:07:21 10:00:00` sorts as text. Photos without a date always come last. */
function compareDates(a: MediaMetadataDTO, b: MediaMetadataDTO, direction: 1 | -1): number {
  const [first, second] = [a.captureDateRaw?.trim(), b.captureDateRaw?.trim()];
  if (!first || !second) return Number(!first) - Number(!second);
  if (first === second) return 0;
  return first < second ? -direction : direction;
}

/** The list already comes in the order of the names, which stays between equal photos. */
export function sortPhotos(items: MediaMetadataDTO[], sort: PhotoSort): MediaMetadataDTO[] {
  switch (sort) {
    case "name":
      return items;
    case "oldest":
      return [...items].sort((a, b) => compareDates(a, b, 1));
    case "newest":
      return [...items].sort((a, b) => compareDates(a, b, -1));
    case "rating":
      return [...items].sort((a, b) => photoRating(b) - photoRating(a));
    case "modified":
      return [...items].sort((a, b) => (b.modifiedAtUnixMs ?? 0) - (a.modifiedAtUnixMs ?? 0));
  }
}

/** Keeps the photos of a folder together, as the contact sheet shows them. */
export function groupByFolder(items: MediaMetadataDTO[]): MediaMetadataDTO[] {
  const folders = new Map<string, MediaMetadataDTO[]>();
  for (const item of items) {
    const folder = item.relativeFolder ?? "";
    const known = folders.get(folder);
    if (known) known.push(item);
    else folders.set(folder, [item]);
  }
  return Array.from(folders.values()).flat();
}
