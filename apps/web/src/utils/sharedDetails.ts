import type {
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PlaceChoiceDTO,
  SharedDateDTO,
  SharedPlaceDTO,
} from "../types/domain";
import { placePatch } from "./photoEdits";
import { photoPlace } from "./photoFields";

/** What some photos of an event can give to the others. */
export interface SharedDetail {
  label: string;
  patch: MediaMetadataPatchDTO;
  /** The photos that miss it. */
  filePaths: string[];
}

/** The date of an event, for its photos without a date. */
export function dateDetail({ displayLabel, exifDateString, missing }: SharedDateDTO): SharedDetail {
  return { label: displayLabel, patch: { exifDateString }, filePaths: missing };
}

/** One of the places of an event, for its photos without a place. The core found both. */
export function placeDetail(choice: PlaceChoiceDTO, missing: string[]): SharedDetail {
  return { label: photoPlace(choice) ?? "", patch: placePatch(choice), filePaths: missing };
}

/** A name for the album of an event: when and where, or else the name of the folder. */
export function eventName(
  photos: MediaMetadataDTO[],
  date: SharedDateDTO | null | undefined,
  place: SharedPlaceDTO | null | undefined,
): string {
  const where = place?.isSure ? photoPlace(place.choices[0])?.split(",")[0] : null;
  const known = [where, date?.displayLabel].filter(Boolean).join(", ");
  if (known) return known;
  const folders = new Set(photos.map(({ relativeFolder }) => relativeFolder ?? ""));
  const [folder] = folders;
  return folders.size === 1 ? (folder.split("/").pop() ?? "") : "";
}
