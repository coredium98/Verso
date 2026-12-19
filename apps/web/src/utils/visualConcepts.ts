import type { MediaMetadataDTO, PhotoScanInsightDTO } from "../types/domain";
import type { PlaceSuggestion } from "./placeSearch";

/**
 * Bilingual FR + EN natural-language visual search dictionary mapping human words
 * to Apple Vision `VNClassifyImageRequest` 1,303 scene taxonomy identifiers.
 */
const VISUAL_CONCEPT_ALIASES: Array<{ queryTerms: string[]; visionTags: string[] }> = [
  {
    queryTerms: ["plage", "mer", "ocean", "sable", "beach", "coast", "seashore", "sea"],
    visionTags: ["beach", "coast", "ocean", "sand", "seashore", "water", "shore"],
  },
  {
    queryTerms: ["parasol", "parapluie", "umbrella", "sunshade"],
    visionTags: ["umbrella", "parasol"],
  },
  {
    queryTerms: [
      "glissade",
      "tobogan",
      "toboggan",
      "parc",
      "aquatique",
      "piscine",
      "baignade",
      "maillot",
      "slide",
      "waterpark",
      "pool",
      "playground",
      "swim",
      "swimsuit",
    ],
    visionTags: [
      "slide_toy",
      "playground",
      "park",
      "swimming_pool",
      "swimsuit",
      "water_park",
      "recreation",
    ],
  },
  {
    queryTerms: [
      "mariage",
      "mariee",
      "marie",
      "noces",
      "eglise",
      "wedding",
      "bride",
      "groom",
      "church",
    ],
    visionTags: [
      "wedding",
      "bride",
      "groom",
      "wedding_dress",
      "church",
      "cathedral",
      "ceremony",
      "bouquet",
    ],
  },
  {
    queryTerms: [
      "gateau",
      "anniversaire",
      "fete",
      "bougie",
      "chandelle",
      "cake",
      "birthday",
      "party",
      "candle",
    ],
    visionTags: ["cake", "birthday_cake", "candle", "dessert", "party", "celebration", " pastry"],
  },
  {
    queryTerms: ["chien", "chiot", "dog", "puppy", "canine"],
    visionTags: ["dog", "puppy", "canine", "mammal", "pet"],
  },
  {
    queryTerms: ["chat", "chaton", "cat", "kitten", "feline"],
    visionTags: ["cat", "adult_cat", "kitten", "feline"],
  },
  {
    queryTerms: ["neige", "hiver", "ski", "glace", "tempête", "tempete", "snow", "winter", "ice"],
    visionTags: ["snow", "winter", "ski", "skiing", "ice", "sled", "snowman"],
  },
  {
    queryTerms: [
      "foret",
      "bois",
      "arbre",
      "chalet",
      "camping",
      "montagne",
      "forest",
      "tree",
      "woods",
      "cabin",
      "mountain",
    ],
    visionTags: [
      "forest",
      "tree",
      "wood",
      "woods",
      "cabin",
      "cottage",
      "mountain",
      "tent",
      "camping",
      "nature",
    ],
  },
  {
    queryTerms: [
      "bateau",
      "voilier",
      "canot",
      "kayak",
      "lac",
      "riviere",
      "boat",
      "sailboat",
      "canoe",
      "lake",
      "river",
    ],
    visionTags: [
      "boat",
      "sailboat",
      "ship",
      "canoe",
      "kayak",
      "watercraft",
      "lake",
      "river",
      "dock",
    ],
  },
  {
    queryTerms: ["voiture", "auto", "automobile", "camion", "car", "truck", "vehicle"],
    visionTags: ["car", "automobile", "vehicle", "truck", "vintage_car"],
  },
  {
    queryTerms: ["velo", "bicyclette", "moto", "bicycle", "bike", "motorcycle"],
    visionTags: ["bicycle", "bike", "cycling", "motorcycle"],
  },
  {
    queryTerms: ["avion", "aeroport", "voyage", "airplane", "plane", "airport", "aircraft"],
    visionTags: ["airplane", "aircraft", "airport", "airliner", "aviation"],
  },
  {
    queryTerms: [
      "bebe",
      "enfant",
      "enfants",
      "famille",
      "baby",
      "child",
      "kids",
      "toddler",
      "family",
    ],
    visionTags: ["baby", "child", "toddler", "infant", "people", "family"],
  },
  {
    queryTerms: [
      "musee",
      "art",
      "statue",
      "peinture",
      "tableau",
      "monument",
      "museum",
      "painting",
      "sculpture",
    ],
    visionTags: ["museum", "art", "painting", "sculpture", "statue", "monument", "architecture"],
  },
  {
    queryTerms: ["fleur", "fleurs", "jardin", "plante", "flower", "flowers", "garden", "plant"],
    visionTags: ["flower", "blossom", "garden", "plant", "rose", "bouquet"],
  },
  {
    queryTerms: [
      "repas",
      "souper",
      "diner",
      "table",
      "restaurant",
      "nourriture",
      "food",
      "meal",
      "dinner",
    ],
    visionTags: ["food", "meal", "table", "restaurant", "dining", "plate", "drink", "wine"],
  },
  {
    queryTerms: ["soleil", "coucher", "ciel", "nuage", "sunset", "sunrise", "sky"],
    visionTags: ["sunset", "sunrise", "sky", "blue_sky", "dusk", "horizon"],
  },
];

function foldTerm(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function matchesVisualOrOcrInsight(
  insight: PhotoScanInsightDTO | undefined,
  normalizedQueryTerm: string,
): boolean {
  if (!insight || !normalizedQueryTerm) return false;
  const term = foldTerm(normalizedQueryTerm);
  if (term.length < 2) return false;

  // 1. Direct match against OCR text or printed date stamp
  if (insight.suggestedStoryText && foldTerm(insight.suggestedStoryText).includes(term)) {
    return true;
  }
  if (insight.suggestedDateISO && insight.suggestedDateISO.includes(term)) {
    return true;
  }
  if (insight.suggestedDateRaw && foldTerm(insight.suggestedDateRaw).includes(term)) {
    return true;
  }

  if (insight.sceneTags.length === 0) return false;
  const normalizedTags = insight.sceneTags.map((t) => foldTerm(t.replace(/_/g, " ")));
  const rawTags = new Set(insight.sceneTags.map((t) => t.toLowerCase()));

  // 2. Direct substring match on Vision taxonomy identifier (e.g. "umbrella", "park", "outdoor")
  if (normalizedTags.some((tag) => tag.includes(term))) {
    return true;
  }

  // 3. Bilingual FR/EN semantic concept expansion (e.g. "plage" -> "beach", "glissade" -> "slide_toy")
  for (const entry of VISUAL_CONCEPT_ALIASES) {
    const matchesAlias = entry.queryTerms.some(
      (q) => q === term || (term.length >= 3 && q.startsWith(term)),
    );
    if (matchesAlias) {
      for (const vTag of entry.visionTags) {
        const cleanTag = vTag.trim().toLowerCase();
        if (
          rawTags.has(cleanTag) ||
          normalizedTags.some((nt) => nt.includes(cleanTag.replace(/_/g, " ")))
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

export interface NeighborContextSuggestions {
  neighborDateISO: string | null;
  neighborSourceFilename: string | null;
  neighborPlace: PlaceSuggestion | null;
  neighborPlaceText: string | null;
}

function extractIsoFromExifDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{4})[:\-/](\d{2})[:\-/](\d{2})/);
  if (m) {
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  const yOnly = raw.trim().match(/^(\d{4})/);
  return yOnly ? yOnly[1] : null;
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
        const iso = extractIsoFromExifDate(cand.captureDateRaw);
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
          if (cand.gps) {
            neighborPlace = {
              id: `neighbor-${cand.filePath}`,
              label,
              city: cand.city ?? "",
              state: cand.state ?? "",
              country: cand.country ?? "",
              sublocation: cand.sublocation ?? undefined,
              latitude: cand.gps.latitude,
              longitude: cand.gps.longitude,
              source: "local",
            };
          }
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
