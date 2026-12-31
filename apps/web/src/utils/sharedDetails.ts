import type {
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PlaceChoiceDTO,
  SharedPlaceDTO,
  UILanguage,
} from "../types/domain";
import { isoFromExifDate, parseNaturalDate, type ParsedDateResult } from "./dateParser";
import { placePatch } from "./photoEdits";
import { hasPhotoDate, photoPlace } from "./photoFields";

/** What some photos of an event can give to the others. */
export interface SharedDetail {
  label: string;
  patch: MediaMetadataPatchDTO;
  /** The photos that miss it. */
  filePaths: string[];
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

/** The date of an event, from the photos that have one. */
export function sharedDate(photos: MediaMetadataDTO[], language: UILanguage): SharedDetail | null {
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

/** One of the places of an event, for its photos without a place. The core found both. */
export function placeDetail(choice: PlaceChoiceDTO, missing: string[]): SharedDetail {
  return { label: photoPlace(choice) ?? "", patch: placePatch(choice), filePaths: missing };
}

/** A name for the album of an event: when and where, or else the name of the folder. */
export function eventName(
  photos: MediaMetadataDTO[],
  date: SharedDetail | null,
  place: SharedPlaceDTO | null,
): string {
  const where = place?.isSure ? photoPlace(place.choices[0])?.split(",")[0] : null;
  const known = [where, date?.label].filter(Boolean).join(", ");
  if (known) return known;
  const folders = new Set(photos.map(({ relativeFolder }) => relativeFolder ?? ""));
  const [folder] = folders;
  return folders.size === 1 ? (folder.split("/").pop() ?? "") : "";
}
