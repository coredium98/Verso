import type { TranslationCatalog } from "../i18n/types";
import type { EventClueID } from "../types/domain";

/** What the photos of an event have in common, in words. */
export function describeClues(clues: EventClueID[], t: TranslationCatalog): string {
  const names: Record<EventClueID, string> = {
    scene: t.eventClueScene,
    clothes: t.eventClueClothes,
    print: t.eventCluePrint,
    date: t.eventClueDate,
    neighbors: t.eventClueNeighbors,
  };
  const text = clues.map((clue) => names[clue]).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
