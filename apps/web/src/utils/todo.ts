import type { TranslationCatalog } from "../i18n/types";
import type { Lives, MediaMetadataDTO } from "../types/domain";
import { dateProblem } from "./photoDates";
import { hasPhotoCaption, hasPhotoDate, hasPhotoPeople, hasPhotoPlace } from "./photoFields";

export type TodoID =
  "impossibleDate" | "missingPeople" | "missingDate" | "missingPlace" | "missingStory";

/** What can be wrong or missing in a photo. */
const TODO: Record<TodoID, (photo: MediaMetadataDTO, lives: Lives) => boolean> = {
  impossibleDate: (photo, lives) => dateProblem(photo, lives) !== null,
  missingPeople: (photo) => !hasPhotoPeople(photo),
  missingDate: (photo) => !hasPhotoDate(photo),
  missingPlace: (photo) => !hasPhotoPlace(photo),
  missingStory: (photo) => !hasPhotoCaption(photo),
};

export function isTodo(id: TodoID, photo: MediaMetadataDTO, lives: Lives): boolean {
  return TODO[id](photo, lives);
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
