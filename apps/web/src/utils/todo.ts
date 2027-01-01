import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO } from "../types/domain";
import { hasPhotoCaption, hasPhotoDate, hasPhotoPeople, hasPhotoPlace } from "./photoFields";

export type TodoID =
  "impossibleDate" | "missingPeople" | "missingDate" | "missingPlace" | "missingStory";

/** What can be wrong or missing in a photo. */
const TODO: Record<TodoID, (photo: MediaMetadataDTO, impossibleDates: Set<string>) => boolean> = {
  impossibleDate: ({ filePath }, impossibleDates) => impossibleDates.has(filePath),
  missingPeople: (photo) => !hasPhotoPeople(photo),
  missingDate: (photo) => !hasPhotoDate(photo),
  missingPlace: (photo) => !hasPhotoPlace(photo),
  missingStory: (photo) => !hasPhotoCaption(photo),
};

/** The core finds the impossible dates. */
export function isTodo(id: TodoID, photo: MediaMetadataDTO, impossibleDates: Set<string>): boolean {
  return TODO[id](photo, impossibleDates);
}

export function todoLabel(id: TodoID, t: TranslationCatalog): string {
  return {
    impossibleDate: t.todoImpossibleDate,
    missingPeople: t.todoMissingPeople,
    missingDate: t.todoMissingDate,
    missingPlace: t.todoMissingPlace,
    missingStory: t.todoMissingStory,
  }[id];
}
