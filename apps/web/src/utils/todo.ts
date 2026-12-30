import type { TranslationCatalog } from "../i18n/types";
import type { Lives, MediaMetadataDTO } from "../types/domain";
import { dateProblem } from "./photoDates";
import { hasPhotoCaption, hasPhotoDate, hasPhotoPeople, hasPhotoPlace } from "./photoFields";

export type TodoID =
  "impossibleDate" | "missingPeople" | "missingDate" | "missingPlace" | "missingStory";

/** What to do first is first: a wrong date misleads, and only some relatives still know the names. */
const TODO: Record<TodoID, (photo: MediaMetadataDTO, lives: Lives) => boolean> = {
  impossibleDate: (photo, lives) => dateProblem(photo, lives) !== null,
  missingPeople: (photo) => !hasPhotoPeople(photo),
  missingDate: (photo) => !hasPhotoDate(photo),
  missingPlace: (photo) => !hasPhotoPlace(photo),
  missingStory: (photo) => !hasPhotoCaption(photo),
};
const TODO_IDS = Object.keys(TODO) as TodoID[];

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

/** What is left to do in these photos, with the number of photos for each. */
export function listTodo(photos: MediaMetadataDTO[], lives: Lives) {
  return TODO_IDS.map((id) => ({
    id,
    count: photos.filter((photo) => isTodo(id, photo, lives)).length,
  })).filter(({ count }) => count > 0);
}
