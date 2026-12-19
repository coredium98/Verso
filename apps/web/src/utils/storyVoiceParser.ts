import type { UILanguage } from "../types/domain";
import { parseNaturalDate } from "./dateParser";
import { searchLocalPlaces, type PlaceSuggestion } from "./placeSearch";

export interface ExtractedVoiceStory {
  storyText: string;
  dateText: string | null;
  place: PlaceSuggestion | null;
  placeText: string | null;
  people: string[];
}

const SEASON_TO_MONTH: Array<{ pattern: RegExp; monthEn: string }> = [
  {
    pattern: /(?:^|[\s,.'"(])(?:ete|été|summer)\s+(?:de\s+|of\s+)?(18\d{2}|19\d{2}|20[0-2]\d)\b/i,
    monthEn: "July",
  },
  {
    pattern: /(?:^|[\s,.'"(])(?:hiver|winter)\s+(?:de\s+|of\s+)?(18\d{2}|19\d{2}|20[0-2]\d)\b/i,
    monthEn: "January",
  },
  {
    pattern: /(?:^|[\s,.'"(])(?:printemps|spring)\s+(?:de\s+|of\s+)?(18\d{2}|19\d{2}|20[0-2]\d)\b/i,
    monthEn: "April",
  },
  {
    pattern:
      /(?:^|[\s,.'"(])(?:automne|fall|autumn)\s+(?:de\s+|of\s+)?(18\d{2}|19\d{2}|20[0-2]\d)\b/i,
    monthEn: "October",
  },
];

const MONTHS_REGEX_FRAGMENT =
  "janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre|" +
  "january|february|march|april|may|june|july|august|september|october|november|december";

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function cleanSentence(raw: string): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  return collapsed.charAt(0).toUpperCase() + collapsed.slice(1);
}

/**
 * Pure, 100% offline bilingual (FR + EN) extractor turning a spoken memory
 * (e.g. "En juillet 1978 devant le Musée des beaux-arts à Montréal avec Jeanne et Paul")
 * into structured, verifiable Date, Place, People, and Story candidates for the inspector side panel.
 */
export function parseSpokenPhotoStory(
  rawTranscript: string,
  knownPeople: string[],
  language: UILanguage,
): ExtractedVoiceStory {
  const storyText = cleanSentence(rawTranscript);
  if (!storyText) {
    return {
      storyText: "",
      dateText: null,
      place: null,
      placeText: null,
      people: [],
    };
  }

  // 1. Extract Date (exact day+month+year -> month+year -> season+year -> circa+year -> standalone year)
  let dateText: string | null = null;

  const frDayMonthYear = new RegExp(
    `\\b(\\d{1,2})\\s+(${MONTHS_REGEX_FRAGMENT})\\s+(18\\d{2}|19\\d{2}|20[0-2]\\d)\\b`,
    "i",
  );
  const enMonthDayYear = new RegExp(
    `\\b(${MONTHS_REGEX_FRAGMENT})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(18\\d{2}|19\\d{2}|20[0-2]\\d)\\b`,
    "i",
  );
  const monthYear = new RegExp(
    `\\b(${MONTHS_REGEX_FRAGMENT})\\s+(18\\d{2}|19\\d{2}|20[0-2]\\d)\\b`,
    "i",
  );
  const circaYear =
    /\b(?:vers|environ|autour de|circa|around|about)\s+(18\d{2}|19\d{2}|20[0-2]\d)\b/i;
  const standaloneYear = /\b(18\d{2}|19\d{2}|20[0-2]\d)\b/;

  const m1 = storyText.match(frDayMonthYear);
  const m2 = storyText.match(enMonthDayYear);
  const m3 = storyText.match(monthYear);

  if (m1?.[0] && parseNaturalDate(m1[0], language)) {
    dateText = m1[0];
  } else if (m2?.[0] && parseNaturalDate(m2[0], language)) {
    dateText = m2[0];
  } else if (m3?.[0] && parseNaturalDate(m3[0], language)) {
    dateText = m3[0];
  } else {
    for (const s of SEASON_TO_MONTH) {
      const sm = storyText.match(s.pattern);
      if (sm?.[1]) {
        const candidate = `${s.monthEn} ${sm[1]}`;
        if (parseNaturalDate(candidate, language)) {
          dateText = candidate;
          break;
        }
      }
    }
    if (!dateText) {
      const cm = storyText.match(circaYear);
      if (cm?.[1]) {
        dateText = `circa ${cm[1]}`;
      } else {
        const ym = storyText.match(standaloneYear);
        if (ym?.[1] && parseNaturalDate(ym[1], language)) {
          dateText = ym[1];
        }
      }
    }
  }

  // 2. Extract People (known library people mentioned anywhere + capitalized names after "avec / with")
  const foundPeople: string[] = [];
  const seenPeople = new Set<string>();
  const foldedStory = fold(storyText);

  for (const person of knownPeople) {
    const clean = person.trim();
    const key = fold(clean);
    if (!clean || key.length < 2) continue;
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(foldedStory)) {
      if (!seenPeople.has(key)) {
        seenPeople.add(key);
        foundPeople.push(clean);
      }
    }
  }

  const withMatch = storyText.match(
    /\b(?:avec|with)\s+([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'-]*(?:\s+[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'-]*)*(?:(?:\s*,\s*|\s+(?:et|and)\s+)[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'-]*(?:\s+[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'-]*)*)*)/,
  );
  if (withMatch?.[1]) {
    const rawNames = withMatch[1].split(/\s*(?:,|\bet\b|\band\b)\s*/i);
    const stopWords = new Set([
      "le",
      "la",
      "les",
      "mon",
      "ma",
      "mes",
      "notre",
      "nos",
      "the",
      "my",
      "our",
    ]);
    for (const part of rawNames) {
      const clean = part.trim();
      const key = fold(clean);
      if (clean.length >= 2 && !stopWords.has(key) && !seenPeople.has(key)) {
        seenPeople.add(key);
        foundPeople.push(clean);
      }
    }
  }

  // 3. Extract Place (check prepositional spans against offline local gazetteer + keep clean POIs like museums)
  let place: PlaceSuggestion | null = null;
  let placeText: string | null = null;

  const prepRegex =
    /(?:^|\s)(?:devant\s+le|devant\s+la|au|aux|à|a|chez|dans\s+le|dans\s+la|in|at|near)\s+([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’\- ]{2,48}?)(?=\s+(?:à|a|au|aux|avec|with|en|in|at|pendant|durant|le|on)(?:\s|$)|[,.!?]|$)/g;
  const candidateSpans: string[] = [];
  for (const match of storyText.matchAll(prepRegex)) {
    if (match[1]) {
      candidateSpans.push(match[1].trim());
    }
  }

  // Prefer matching known offline cities/landmarks from LOCAL_PLACES while preserving venue prefix if spoken
  let matchedCity: PlaceSuggestion | null = null;
  let venueSublocation: string | null = null;

  for (const span of candidateSpans) {
    const hits = searchLocalPlaces(span);
    const exact = hits.find((h) => fold(h.city) === fold(span));
    if (exact) {
      matchedCity = exact;
    } else if (
      /^(?:musée|musee|parc|église|eglise|château|chateau|hôtel|hotel|plage|mont|lac|museum|park|church|lake|beach)\b/i.test(
        span,
      )
    ) {
      venueSublocation = span;
    } else if (!placeText) {
      placeText = span;
    }
  }

  // Also scan individual capitalized tokens in case city appeared after another preposition ("Musée des beaux-arts à Montréal")
  if (!matchedCity) {
    const words = storyText.match(/[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'-]{2,}/g) ?? [];
    for (const word of words) {
      if (seenPeople.has(fold(word))) continue;
      const hits = searchLocalPlaces(word);
      const exact = hits.find((h) => fold(h.city) === fold(word));
      if (exact) {
        matchedCity = exact;
        break;
      }
    }
  }

  if (matchedCity && venueSublocation) {
    place = {
      ...matchedCity,
      sublocation: venueSublocation,
      label: `${venueSublocation}, ${matchedCity.city}`,
    };
    placeText = place.label;
  } else if (matchedCity) {
    place = matchedCity;
    placeText = matchedCity.label;
  } else if (venueSublocation) {
    placeText = venueSublocation;
  }

  return {
    storyText,
    dateText,
    place,
    placeText,
    people: foundPeople,
  };
}
