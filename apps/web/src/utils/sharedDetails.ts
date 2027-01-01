import type { MediaMetadataPatchDTO, PlaceChoiceDTO, SharedDateDTO } from "../types/domain";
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
