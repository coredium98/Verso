import type { TranslationCatalog } from "../i18n/types";
import type { FolderSliceDTO, PhotoGap } from "../types/domain";

/** The part of a folder that is opened from its overview. The core knows which photos it has. */
export type FolderPart =
  { slice: FolderSliceDTO } | { /** A place on the map. */ label: string; among: string[] };

export function gapLabel(gap: PhotoGap, t: TranslationCatalog): string {
  return {
    impossibleDate: t.todoImpossibleDate,
    missingPeople: t.todoMissingPeople,
    missingDate: t.todoMissingDate,
    missingPlace: t.todoMissingPlace,
    missingStory: t.todoMissingStory,
  }[gap];
}

export function partTitle(part: FolderPart, t: TranslationCatalog): string {
  if ("among" in part) return part.label;
  const { slice } = part;
  switch (slice.kind) {
    case "person":
      return slice.name;
    case "year":
      return String(slice.year);
    case "decade":
      return `${slice.decade}s`;
    case "place":
      return slice.place;
    case "gap":
      return gapLabel(slice.gap, t);
  }
}
