import type { TranslationCatalog } from "../i18n/types";
import type { BirthYears, MediaMetadataDTO } from "../types/domain";
import { dateProblem } from "./photoDates";
import { hasPhotoCaption, hasPhotoDate, hasPhotoPeople, hasPhotoPlace } from "./photoFields";

export type TodoID =
  "impossibleDate" | "missingPeople" | "missingDate" | "missingPlace" | "missingStory";

/** What to do first is first: a wrong date misleads, and only some relatives still know the names. */
const TODO: Record<TodoID, (photo: MediaMetadataDTO, birthYears: BirthYears) => boolean> = {
  impossibleDate: (photo, birthYears) => dateProblem(photo, birthYears) !== null,
  missingPeople: (photo) => !hasPhotoPeople(photo),
  missingDate: (photo) => !hasPhotoDate(photo),
  missingPlace: (photo) => !hasPhotoPlace(photo),
  missingStory: (photo) => !hasPhotoCaption(photo),
};
const TODO_IDS = Object.keys(TODO) as TodoID[];

export function isTodo(id: TodoID, photo: MediaMetadataDTO, birthYears: BirthYears): boolean {
  return TODO[id](photo, birthYears);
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
export function listTodo(photos: MediaMetadataDTO[], birthYears: BirthYears) {
  return TODO_IDS.map((id) => ({
    id,
    count: photos.filter((photo) => isTodo(id, photo, birthYears)).length,
  })).filter(({ count }) => count > 0);
}
