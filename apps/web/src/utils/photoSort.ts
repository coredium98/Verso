import type { PhotoViewPayload } from "../types/domain";

/** The orders of the list, and what the shared core does for each. */
export const PHOTO_SORTS = {
  name: { sort: "name", isDescending: false },
  oldest: { sort: "date", isDescending: false },
  newest: { sort: "date", isDescending: true },
  modified: { sort: "modified", isDescending: true },
  rating: { sort: "rating", isDescending: true },
} as const satisfies Record<string, Pick<PhotoViewPayload, "sort" | "isDescending">>;

export type PhotoSort = keyof typeof PHOTO_SORTS;

export function isPhotoSort(value: string | null): value is PhotoSort {
  return value !== null && value in PHOTO_SORTS;
}
