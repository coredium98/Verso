import { isoFromExifDate } from "./dateParser";
import type { MediaMetadataDTO } from "../types/domain";
import { placeOfPhoto } from "./photoDraft";
import type { PlaceSuggestion } from "./placeSearch";

export interface NeighborContextSuggestions {
  neighborDateISO: string | null;
  neighborSourceFilename: string | null;
  neighborPlace: PlaceSuggestion | null;
  neighborPlaceText: string | null;
}

/**
 * Inspects nearby photos (`+/- 4` positions) within the same subfolder/roll to suggest
 * verifiable date and place candidates ONLY when those fields are missing on the selection.
 */
export function computeRollNeighborSuggestions(
  selectedItems: MediaMetadataDTO[],
  allFolderItems: MediaMetadataDTO[],
): NeighborContextSuggestions {
  if (selectedItems.length === 0 || allFolderItems.length < 2) {
    return {
      neighborDateISO: null,
      neighborSourceFilename: null,
      neighborPlace: null,
      neighborPlaceText: null,
    };
  }

  const anchor = selectedItems[0];
  if (!anchor) {
    return {
      neighborDateISO: null,
      neighborSourceFilename: null,
      neighborPlace: null,
      neighborPlaceText: null,
    };
  }

  const selectedSet = new Set(selectedItems.map((s) => s.filePath));
  const sameFolder = allFolderItems.filter(
    (item) => (item.relativeFolder ?? "") === (anchor.relativeFolder ?? ""),
  );
  const anchorIdx = sameFolder.findIndex((i) => i.filePath === anchor.filePath);
  if (anchorIdx === -1) {
    return {
      neighborDateISO: null,
      neighborSourceFilename: null,
      neighborPlace: null,
      neighborPlaceText: null,
    };
  }

  let neighborDateISO: string | null = null;
  let neighborSourceFilename: string | null = null;
  let neighborPlace: PlaceSuggestion | null = null;
  let neighborPlaceText: string | null = null;

  for (let radius = 1; radius <= 4; radius += 1) {
    for (const candidateIdx of [anchorIdx - radius, anchorIdx + radius]) {
      if (candidateIdx < 0 || candidateIdx >= sameFolder.length) continue;
      const cand = sameFolder[candidateIdx];
      if (!cand || selectedSet.has(cand.filePath)) continue;

      if (!neighborDateISO) {
        const iso = isoFromExifDate(cand.captureDateRaw);
        if (iso) {
          neighborDateISO = iso;
          neighborSourceFilename = cand.filename;
        }
      }

      if (!neighborPlaceText) {
        const labelParts = [cand.sublocation, cand.city, cand.country].filter((p): p is string =>
          Boolean(p && p.trim()),
        );
        if (labelParts.length > 0) {
          const label = labelParts.join(", ");
          neighborPlaceText = label;
          neighborPlace = placeOfPhoto(cand);
        }
      }

      if (neighborDateISO && neighborPlaceText) {
        break;
      }
    }
    if (neighborDateISO && neighborPlaceText) {
      break;
    }
  }

  return {
    neighborDateISO,
    neighborSourceFilename,
    neighborPlace,
    neighborPlaceText,
  };
}
