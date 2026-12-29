import type { MediaMetadataDTO, MediaMetadataPatchDTO, UILanguage } from "../types/domain";
import { isoFromExifDate, parseNaturalDate, type ParsedDateResult } from "./dateParser";
import { placePatch } from "./photoEdits";
import { hasPhotoDate, hasPhotoPlace, photoPlace } from "./photoFields";

/** What some photos of an event can give to the others. */
export interface SharedDetail {
  label: string;
  patch: MediaMetadataPatchDTO;
  /** The photos that miss it. */
  filePaths: string[];
}

export interface SharedDetails {
  date: SharedDetail | null;
  place: SharedDetail | null;
}

/** The value found the most often. The first one wins a tie. */
function mostCommon<T>(values: T[], keyOf: (value: T) => string): T | null {
  const counts = new Map<string, { value: T; count: number }>();
  for (const value of values) {
    const known = counts.get(keyOf(value));
    if (known) known.count += 1;
    else counts.set(keyOf(value), { value, count: 1 });
  }
  let best: { value: T; count: number } | null = null;
  for (const entry of counts.values()) {
    if (!best || entry.count > best.count) best = entry;
  }
  return best?.value ?? null;
}

function readDate({ captureDateRaw }: MediaMetadataDTO, language: UILanguage) {
  const day = isoFromExifDate(captureDateRaw);
  if (!day) return null;
  // Verso writes this when only the month or the year is known.
  const isVague = captureDateRaw?.trim().endsWith("01 12:00:00") ?? false;
  const known = isVague ? day.slice(0, day.slice(5, 7) === "01" ? 4 : 7) : day;
  return parseNaturalDate(known, language);
}

function sharedDate(photos: MediaMetadataDTO[], language: UILanguage): SharedDetail | null {
  const dates = photos.flatMap((photo) => readDate(photo, language) ?? []);
  const exact = dates.filter(({ precision }) => precision === "exact");
  const keyOf = (date: ParsedDateResult) => date.exifDateString;
  const date = mostCommon(exact.length > 0 ? exact : dates, keyOf);
  if (!date) return null;
  const { displayLabel, exifDateString, iptcDateString } = date;
  return {
    label: displayLabel,
    patch: { exifDateString, iptcDateString },
    filePaths: photos.flatMap((photo) => (hasPhotoDate(photo) ? [] : photo.filePath)),
  };
}

function sharedPlace(photos: MediaMetadataDTO[]): SharedDetail | null {
  const placeOf = (photo: MediaMetadataDTO) => photoPlace(photo) ?? "";
  const located = mostCommon(photos.filter(hasPhotoPlace), placeOf);
  if (!located) return null;
  return {
    label: placeOf(located),
    patch: placePatch(located),
    filePaths: photos.flatMap((photo) => (hasPhotoPlace(photo) ? [] : photo.filePath)),
  };
}

/** The date and the place of an event, from the photos that have them. */
export function sharedDetails(photos: MediaMetadataDTO[], language: UILanguage): SharedDetails {
  return { date: sharedDate(photos, language), place: sharedPlace(photos) };
}

/** A name for the album of an event: when and where, or else the name of the folder. */
export function eventName(photos: MediaMetadataDTO[], { date, place }: SharedDetails): string {
  const known = [place?.label.split(",")[0], date?.label].filter(Boolean).join(", ");
  if (known) return known;
  const folders = new Set(photos.map(({ relativeFolder }) => relativeFolder ?? ""));
  const [folder] = folders;
  return folders.size === 1 ? (folder.split("/").pop() ?? "") : "";
}
