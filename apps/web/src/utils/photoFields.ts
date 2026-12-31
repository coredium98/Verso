import type { MediaMetadataDTO } from "../types/domain";

function filled(values: Array<string | null | undefined>): string[] {
  return values.filter((value): value is string => Boolean(value?.trim()));
}

/** Names without repeats. "paul" and "Paul" are the same person: the first spelling stays. */
export function uniqueNames(names: Iterable<string>): string[] {
  const byKey = new Map<string, string>();
  for (const name of names) {
    const trimmed = name.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !byKey.has(key)) byKey.set(key, trimmed);
  }
  return Array.from(byKey.values());
}

/** Everyone in the photo, from its keywords and its named faces. */
export function photoPeople(item: MediaMetadataDTO): string[] {
  const faces = (item.faceRegions ?? []).map((face) => face.name);
  return uniqueNames([...(item.people ?? []), ...faces]);
}

/** The fields of a photo, or of a place that a photo can receive. */
export type PlaceFields = Pick<
  MediaMetadataDTO,
  "gps" | "sublocation" | "city" | "state" | "country"
>;

export function photoPlaceParts(item: PlaceFields): string[] {
  return filled([item.sublocation, item.city, item.state, item.country]);
}

/** The place without the province or state, for narrow columns. */
export function shortPhotoPlace(item: MediaMetadataDTO): string | null {
  return filled([item.sublocation, item.city, item.country]).join(", ") || null;
}

/** The place, or the position when the place has no name. */
export function photoPlace(item: PlaceFields): string | null {
  const place = photoPlaceParts(item).join(", ");
  if (place) return place;
  return item.gps ? `${item.gps.latitude.toFixed(4)}, ${item.gps.longitude.toFixed(4)}` : null;
}

export function hasPhotoDate(item: MediaMetadataDTO): boolean {
  return Boolean(item.captureDateRaw?.trim());
}

export function hasPhotoPlace(item: MediaMetadataDTO): boolean {
  return photoPlace(item) !== null;
}

export function hasPhotoPeople(item: MediaMetadataDTO): boolean {
  return photoPeople(item).length > 0;
}

export function hasPhotoCaption(item: MediaMetadataDTO): boolean {
  return Boolean(item.caption?.trim());
}

export function isPhotoIncomplete(item: MediaMetadataDTO): boolean {
  return ![hasPhotoDate, hasPhotoPlace, hasPhotoPeople, hasPhotoCaption].every((has) => has(item));
}

/** A photo that can be opened now. The others are videos, or files that are still in the cloud. */
export function isLocalPhoto(item: MediaMetadataDTO): boolean {
  return item.mediaKind === "photo" && !item.isCloudEvicted;
}

/** One photo of each file format. */
export function formatSamples(photos: MediaMetadataDTO[]): string[] {
  const samples = new Map<string, string>();
  for (const { filename, filePath } of photos) {
    const format = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
    if (!samples.has(format)) samples.set(format, filePath);
  }
  return [...samples.values()];
}
