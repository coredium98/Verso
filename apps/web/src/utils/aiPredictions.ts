import { getCatalog, type TranslationCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type {
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PhotoScanInsightDTO,
  SharedPlaceDTO,
  UILanguage,
} from "../types/domain";
import { formatExistingExifDate, isoFromExifDate, parseNaturalDate } from "./dateParser";
import { placePatch } from "./photoEdits";
import { hasPhotoDate, hasPhotoPlace, isLocalPhoto, photoPlace, uniqueNames } from "./photoFields";
import { pad2, removeAccents, stripExtension } from "./text";

export type DatePredictionSource = "ocr" | "rollSibling" | "filename" | "folder";

export interface PhotoDatePrediction {
  filePath: string;
  /** String compatible with `parseNaturalDate` so clicking Verify fills the smart date box cleanly. */
  dateInputValue: string;
  exifDateString: string;
  iptcDateString: string;
  displayLabel: string;
  confidence: number;
  source: DatePredictionSource;
  reason: string;
  eventTitle: string | null;
  dismissKey: string;
}

export interface BatchEventDateGroup {
  groupID: string;
  title: string;
  dateInputValue: string;
  exifDateString: string;
  iptcDateString: string;
  displayLabel: string;
  confidence: number;
  source: DatePredictionSource;
  reason: string;
  /** The person wants to check it alone. */
  isOneByOne: boolean;
  filePaths: string[];
  sampleItems: MediaMetadataDTO[];
  dismissKeys: string[];
}

export interface BatchRollPlaceGroup {
  groupID: string;
  title: string;
  placeLabel: string;
  patch: MediaMetadataPatchDTO;
  confidence: number;
  reason: string;
  filePaths: string[];
  sampleItems: MediaMetadataDTO[];
  dismissKeys: string[];
}

export interface LocalCaptionSuggestion {
  filePath: string;
  caption: string;
  confidence: number;
  dismissKey: string;
}

const GENERIC_CAMERA_PREFIXES = new Set([
  "img",
  "dsc",
  "dscn",
  "dscf",
  "dcim",
  "scan",
  "pict",
  "photo",
  "image",
  "file",
  "frame",
  "copy",
  "copie",
  "untitled",
  "pxl",
  "mvimg",
]);

const HOLIDAY_PATTERNS: Array<{
  regex: RegExp;
  month: number;
  day: number | null;
  labelFr: string;
  labelEn: string;
  confidence: number;
}> = [
  {
    regex: /\b(?:noel|christmas|xmas)\b/i,
    month: 12,
    day: 25,
    labelFr: "Noël",
    labelEn: "Christmas",
    confidence: 92,
  },
  {
    regex: /\b(?:nouvel\s+an|jour\s+de\s+l'?an|new\s+year)\b/i,
    month: 1,
    day: 1,
    labelFr: "Nouvel An",
    labelEn: "New Year",
    confidence: 91,
  },
  {
    regex: /\bhalloween\b/i,
    month: 10,
    day: 31,
    labelFr: "Halloween",
    labelEn: "Halloween",
    confidence: 91,
  },
  {
    regex: /\b(?:saint[- ]?jean|st[- ]?jean)\b/i,
    month: 6,
    day: 24,
    labelFr: "Saint-Jean",
    labelEn: "Saint-Jean",
    confidence: 91,
  },
  {
    regex: /\b(?:paques|easter)\b/i,
    month: 4,
    day: null,
    labelFr: "Pâques",
    labelEn: "Easter",
    confidence: 85,
  },
  {
    regex: /\b(?:action\s+de\s+grace|thanksgiving)\b/i,
    month: 10,
    day: null,
    labelFr: "Action de grâce",
    labelEn: "Thanksgiving",
    confidence: 85,
  },
];

const SEASON_PATTERNS: Array<{
  regex: RegExp;
  month: number;
  inputFr: string;
  inputEn: string;
  labelFr: string;
  labelEn: string;
}> = [
  {
    regex: /\b(?:hiver|winter)\b/i,
    month: 1,
    inputFr: "hiver",
    inputEn: "winter",
    labelFr: "Hiver",
    labelEn: "Winter",
  },
  {
    regex: /\b(?:printemps|spring)\b/i,
    month: 4,
    inputFr: "printemps",
    inputEn: "spring",
    labelFr: "Printemps",
    labelEn: "Spring",
  },
  {
    regex: /\b(?:ete|summer)\b/i,
    month: 7,
    inputFr: "été",
    inputEn: "summer",
    labelFr: "Été",
    labelEn: "Summer",
  },
  {
    regex: /\b(?:automne|autumn|fall)\b/i,
    month: 10,
    inputFr: "automne",
    inputEn: "autumn",
    labelFr: "Automne",
    labelEn: "Autumn",
  },
];

const MONTH_PATTERNS: Array<{ regex: RegExp; month: number; nameFr: string; nameEn: string }> = [
  { regex: /\b(?:janvier|january|janv\.?)\b/i, month: 1, nameFr: "janvier", nameEn: "January" },
  { regex: /\b(?:fevrier|february|fevr?\.?)\b/i, month: 2, nameFr: "février", nameEn: "February" },
  { regex: /\b(?:mars|march)\b/i, month: 3, nameFr: "mars", nameEn: "March" },
  { regex: /\b(?:avril|april)\b/i, month: 4, nameFr: "avril", nameEn: "April" },
  { regex: /\b(?:mai|may)\b/i, month: 5, nameFr: "mai", nameEn: "May" },
  { regex: /\b(?:juin|june)\b/i, month: 6, nameFr: "juin", nameEn: "June" },
  { regex: /\b(?:juillet|july|juill?\.?)\b/i, month: 7, nameFr: "juillet", nameEn: "July" },
  { regex: /\b(?:aout|august)\b/i, month: 8, nameFr: "août", nameEn: "August" },
  {
    regex: /\b(?:septembre|september|sept\.?)\b/i,
    month: 9,
    nameFr: "septembre",
    nameEn: "September",
  },
  { regex: /\b(?:octobre|october|oct\.?)\b/i, month: 10, nameFr: "octobre", nameEn: "October" },
  { regex: /\b(?:novembre|november|nov\.?)\b/i, month: 11, nameFr: "novembre", nameEn: "November" },
  { regex: /\b(?:decembre|december|dec\.?)\b/i, month: 12, nameFr: "décembre", nameEn: "December" },
];

const SCENE_CAPTION_PHRASES: Array<{
  tags: string[];
  fr: string;
  en: string;
}> = [
  {
    tags: ["wedding", "bride", "groom", "wedding_dress"],
    fr: "Mariage",
    en: "Wedding",
  },
  {
    tags: ["christmas_tree", "christmas"],
    fr: "Fête de Noël",
    en: "Christmas celebration",
  },
  {
    tags: ["birthday_cake", "cake", "candle"],
    fr: "Fête d'anniversaire",
    en: "Birthday celebration",
  },
  {
    tags: ["water_park", "slide_toy"],
    fr: "Au parc aquatique",
    en: "At the water park",
  },
  {
    tags: ["swimming_pool"],
    fr: "À la piscine",
    en: "At the swimming pool",
  },
  {
    tags: ["beach", "seashore", "coast", "sand"],
    fr: "À la plage",
    en: "At the beach",
  },
  {
    tags: ["snow", "ski", "skiing", "sled", "snowman"],
    fr: "Dans la neige",
    en: "In the snow",
  },
  {
    tags: ["boat", "sailboat", "canoe", "kayak", "lake", "dock"],
    fr: "Au bord de l'eau",
    en: "By the water",
  },
  {
    tags: ["mountain", "cabin", "cottage", "camping", "tent"],
    fr: "En nature",
    en: "Outdoors in nature",
  },
  {
    tags: ["forest", "woods", "tree"],
    fr: "En forêt",
    en: "In the forest",
  },
  {
    tags: ["museum", "painting", "sculpture", "statue", "monument"],
    fr: "Visite culturelle",
    en: "Museum visit",
  },
  {
    tags: ["vintage_car", "car", "automobile"],
    fr: "Avec la voiture",
    en: "With the car",
  },
  {
    tags: ["food", "meal", "dining", "restaurant", "table"],
    fr: "Repas en famille",
    en: "Family meal",
  },
  {
    tags: ["flower", "blossom", "garden", "bouquet"],
    fr: "Au jardin",
    en: "In the garden",
  },
  {
    tags: ["dog", "puppy"],
    fr: "Avec le chien",
    en: "With the dog",
  },
  {
    tags: ["cat", "kitten"],
    fr: "Avec le chat",
    en: "With the cat",
  },
  {
    tags: ["sunset", "sunrise"],
    fr: "Au coucher du soleil",
    en: "At sunset",
  },
];

function isValidHistoricalYear(year: number): boolean {
  return Number.isInteger(year) && year >= 1880 && year <= new Date().getFullYear();
}

/**
 * Extracts a film-roll or scanner batch identifier from a filename so photos from the same
 * scanned roll (e.g. `596295-004.tif`, `675757 - Noel 1997 - 01.tif`, `ZDIRECTFILM - 20 Ans 02.tif`)
 * can share date and place predictions cleanly.
 */
export function extractRollPrefix(filename: string): string | null {
  const stem = stripExtension(filename).trim();
  if (!stem) return null;

  // 1. Numeric lab roll code of 5..8 digits (avoids confusing 4-digit years like 1995)
  const numericRoll = stem.match(/^(\d{5,8})(?:[\s_-]|$)/);
  if (numericRoll?.[1]) {
    return numericRoll[1];
  }

  // 2. Lab film brand/order prefix (e.g. "ZDIRECTFILM - 20 Ans", "KODAK123 - 01")
  const labCode = stem.match(/^([A-Z][A-Z0-9]{4,14})\s*[-_]\s*/);
  if (labCode?.[1] && !GENERIC_CAMERA_PREFIXES.has(labCode[1].toLowerCase())) {
    return labCode[1];
  }

  // 3. Named series prefix preceding a trailing frame counter (e.g. "Vacance - 1985 - 004" -> "Vacance - 1985")
  const namedSeries = stem.match(/^(.+?)\s*[-_]\s*\d{2,4}(?:\s*\(\d+\))?$/);
  if (namedSeries?.[1]) {
    const candidate = namedSeries[1].trim();
    const firstWord = candidate.split(/[\s_-]+/)[0]?.toLowerCase() ?? "";
    if (candidate.length >= 4 && !GENERIC_CAMERA_PREFIXES.has(firstWord)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Extracts a clean human-readable event label from a subfolder or filename
 * (e.g. `"1996 - 30 ans Papa"` -> `"30 ans Papa"`, `"675757 - Noel 1997 - 004.tif"` -> `"Noel 1997"`).
 */
export function extractCleanEventTitle(
  filename: string,
  relativeFolder?: string | null,
): string | null {
  const candidates: string[] = [];
  const leafFolder = (relativeFolder ?? "")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^(?:18|19|20)\d0s$/i.test(s))
    .pop();
  if (leafFolder) {
    candidates.push(leafFolder);
  }
  candidates.push(stripExtension(filename));

  for (const raw of candidates) {
    let cleaned = raw
      // Remove leading 5-8 digit lab roll numbers or lab brand prefixes
      .replace(/^\d{5,8}\s*[-_]\s*/, "")
      .replace(/^[A-Z]{5,14}\s*[-_]\s*/, "")
      // Remove trailing frame numbers, _verso, _restored, _crop_1
      .replace(/(?:[-_\s]+(?:verso|back|dos|restored|crop_\d+))+$/i, "")
      .replace(/\s*[-_]\s*\d{1,4}(?:\s*\(\d+\))?$/, "")
      // Remove leading or trailing standalone 4-digit years with dash separator
      .replace(/^(?:18|19|20)\d{2}\s*[-_]\s*/, "")
      .replace(/\s*[-_]\s*(?:18|19|20)\d{2}$/, "")
      .replace(/[_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (
      cleaned.length >= 3 &&
      !/^\d+$/.test(cleaned) &&
      !GENERIC_CAMERA_PREFIXES.has(cleaned.toLowerCase())
    ) {
      // Capitalize first letter cleanly
      cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
      return cleaned;
    }
  }
  return null;
}

interface ParsedTextDateHint {
  dateInputValue: string;
  exifDateString: string;
  iptcDateString: string;
  displayLabel: string;
  confidence: number;
}

/**
 * Extracts a structured historical date hint from an arbitrary filename or folder segment.
 */
export function extractDateHintFromText(
  rawText: string,
  language: UILanguage,
  baseSource: "filename" | "folder",
): ParsedTextDateHint | null {
  const text = rawText.trim();
  if (!text) return null;
  const folded = removeAccents(text);

  // 1. Explicit full ISO or DMY date inside text (e.g. "1985-07-14", "1996.04.23")
  const isoMatch = folded.match(
    /(?:^|[^\d])((?:18|19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[^\d])/,
  );
  if (isoMatch) {
    const parsed = parseNaturalDate(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`, language);
    if (parsed) {
      return {
        dateInputValue: `${parsed.year}-${pad2(parsed.month ?? 1)}-${pad2(parsed.day ?? 1)}`,
        exifDateString: parsed.exifDateString,
        iptcDateString: parsed.iptcDateString,
        displayLabel: parsed.displayLabel,
        confidence: baseSource === "filename" ? 94 : 92,
      };
    }
  }

  // 2. Find specific 4-digit year (excluding decade buckets like "1980s" or "1990s")
  const yearMatches = Array.from(folded.matchAll(/(?:^|[^\d])((?:18|19|20)\d{2})(?!s\b|[\d])/gi))
    .map((m) => Number(m[1]))
    .filter(isValidHistoricalYear);

  if (yearMatches.length > 0) {
    const year = yearMatches[0];

    // 2a. Check holidays alongside the year (e.g. "675757 - Noel 1997")
    for (const h of HOLIDAY_PATTERNS) {
      if (h.regex.test(folded)) {
        const day = h.day ?? 1;
        const iso = h.day ? `${year}-${pad2(h.month)}-${pad2(day)}` : `${year}-${pad2(h.month)}`;
        const holidayLabel = `${language === "en" ? h.labelEn : h.labelFr} ${year}`;
        return {
          dateInputValue: iso,
          exifDateString: `${year}:${pad2(h.month)}:${pad2(day)} 12:00:00`,
          iptcDateString: `${year}${pad2(h.month)}${pad2(day)}`,
          displayLabel: holidayLabel,
          confidence: h.confidence,
        };
      }
    }

    // 2b. Check explicit month name alongside the year (e.g. "Juillet 1985")
    for (const mo of MONTH_PATTERNS) {
      if (mo.regex.test(folded)) {
        const parsed = parseNaturalDate(`${year}-${pad2(mo.month)}`, language);
        if (parsed) {
          return {
            dateInputValue: `${year}-${pad2(mo.month)}`,
            exifDateString: parsed.exifDateString,
            iptcDateString: parsed.iptcDateString,
            displayLabel: parsed.displayLabel,
            confidence: baseSource === "filename" ? 91 : 90,
          };
        }
      }
    }

    // 2c. Check season alongside the year (e.g. "1995 - Été")
    for (const s of SEASON_PATTERNS) {
      if (s.regex.test(folded)) {
        const inputStr = `${language === "en" ? s.inputEn : s.inputFr} ${year}`;
        const label = `${language === "en" ? s.labelEn : s.labelFr} ${year}`;
        return {
          dateInputValue: inputStr,
          exifDateString: `${year}:${pad2(s.month)}:01 12:00:00`,
          iptcDateString: `${year}${pad2(s.month)}01`,
          displayLabel: label,
          confidence: baseSource === "filename" ? 89 : 88,
        };
      }
    }

    // 2d. Specific year only (e.g. "Vacance - 1985 - 004.tif" or "1996 - 30 ans Papa")
    const parsedYear = parseNaturalDate(String(year), language);
    if (parsedYear) {
      return {
        dateInputValue: String(year),
        exifDateString: parsedYear.exifDateString,
        iptcDateString: parsedYear.iptcDateString,
        displayLabel: parsedYear.displayLabel,
        confidence: baseSource === "filename" ? 90 : 88,
      };
    }
  }

  // 3. Decade fallback ("1980s", "Années 1970") only when no specific year exists
  const decadeMatch = folded.match(/(?:annees?\s+)?((?:18|19|20)\d0)s\b/i);
  if (decadeMatch?.[1]) {
    const base = Number(decadeMatch[1]);
    if (isValidHistoricalYear(base)) {
      const parsedDecade = parseNaturalDate(`${base}s`, language);
      if (parsedDecade) {
        return {
          dateInputValue: `${base}s`,
          exifDateString: parsedDecade.exifDateString,
          iptcDateString: parsedDecade.iptcDateString,
          displayLabel: parsedDecade.displayLabel,
          confidence: 70,
        };
      }
    }
  }

  return null;
}

/**
 * Predicts the strongest verifiable historical date for a single undated photo using:
 * 1) Printed film quartz OCR date (if present)
 * 2) Verified date from a sibling photo on the exact same film roll
 * 3) Filename date/holiday/season (overrides conflicting parent folder year)
 * 4) Leaf subfolder / parent folder date/holiday/season
 */
export function predictDateForPhoto(
  item: MediaMetadataDTO,
  allFolderItems: MediaMetadataDTO[],
  insight: PhotoScanInsightDTO | undefined,
  language: UILanguage,
  dismissedKeys?: Set<string>,
): PhotoDatePrediction | null {
  if (item.mediaKind !== "photo" || hasPhotoDate(item)) {
    return null;
  }

  const t = getCatalog(language);
  const eventTitle = extractCleanEventTitle(item.filename, item.relativeFolder);
  const dismissKey = `pred_date:${item.filePath}`;

  // 1. Printed quartz OCR date
  if (insight?.suggestedDateISO && !dismissedKeys?.has(`ocr_date:${item.filePath}`)) {
    // Only the person can tell whether 5 7 94 is in July or in May.
    if (insight.otherDateISO) return null;
    const parsed = parseNaturalDate(insight.suggestedDateISO, language);
    if (parsed) {
      return {
        filePath: item.filePath,
        dateInputValue: insight.suggestedDateISO,
        exifDateString: parsed.exifDateString,
        iptcDateString: parsed.iptcDateString,
        displayLabel: parsed.displayLabel,
        confidence: 92,
        source: "ocr",
        reason: fill(t.reasonPrintedDate, {
          date: insight.suggestedDateRaw ?? insight.suggestedDateISO,
        }),
        eventTitle,
        dismissKey: `ocr_date:${item.filePath}`,
      };
    }
  }

  if (dismissedKeys?.has(dismissKey)) {
    return null;
  }

  // 2. Sibling on the exact same physical film roll with an already verified EXIF date
  const rollPrefix = extractRollPrefix(item.filename);
  if (rollPrefix) {
    const datedSibling = datedPhotoByRoll(allFolderItems).get(rollKey(item, rollPrefix));
    if (datedSibling?.captureDateRaw) {
      const iso = isoFromExifDate(datedSibling.captureDateRaw);
      const parsed = iso ? parseNaturalDate(iso, language) : null;
      if (iso && parsed) {
        return {
          filePath: item.filePath,
          dateInputValue: iso,
          exifDateString: parsed.exifDateString,
          iptcDateString: parsed.iptcDateString,
          displayLabel: parsed.displayLabel,
          confidence: 91,
          source: "rollSibling",
          reason: fill(t.reasonSameRoll, { roll: rollPrefix, filename: datedSibling.filename }),
          eventTitle,
          dismissKey,
        };
      }
    }
  }

  // 3. Filename year / holiday / season (checked before folder so "Vacance - 1985 - 004.tif" inside "1980 - Vacance" wins cleanly)
  const fileHint = extractDateHintFromText(stripExtension(item.filename), language, "filename");
  if (fileHint) {
    return {
      filePath: item.filePath,
      ...fileHint,
      source: "filename",
      reason: fill(t.reasonFilename, { filename: item.filename }),
      eventTitle,
      dismissKey,
    };
  }

  // 4. Subfolder segments (most specific leaf folder first, ignoring generic decade parents if leaf has a date)
  const folderSegments = (item.relativeFolder ?? "")
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean)
    .reverse();

  for (const seg of folderSegments) {
    const folderHint = extractDateHintFromText(seg, language, "folder");
    if (folderHint) {
      return {
        filePath: item.filePath,
        ...folderHint,
        source: "folder",
        reason: fill(t.reasonFolder, { folder: seg }),
        eventTitle,
        dismissKey,
      };
    }
  }

  return null;
}

function rollKey(item: MediaMetadataDTO, rollPrefix: string): string {
  return `${item.relativeFolder ?? ""}::${rollPrefix.toLowerCase()}`;
}

const datedPhotosByList = new WeakMap<MediaMetadataDTO[], Map<string, MediaMetadataDTO>>();

/** First dated photo of each film roll. Built once per list, since lists are never modified. */
function datedPhotoByRoll(items: MediaMetadataDTO[]): Map<string, MediaMetadataDTO> {
  let byRoll = datedPhotosByList.get(items);
  if (!byRoll) {
    byRoll = new Map();
    for (const item of items) {
      if (!hasPhotoDate(item)) continue;
      const rollPrefix = extractRollPrefix(item.filename);
      const key = rollPrefix && rollKey(item, rollPrefix);
      if (key && !byRoll.has(key)) byRoll.set(key, item);
    }
    datedPhotosByList.set(items, byRoll);
  }
  return byRoll;
}

/** What the person said about the printed dates of the folders. */
export interface PrintedDatesPolicy {
  /** Photos that are proposed with their whole folder. `null` when it is not known yet. */
  withFolder: Set<string> | null;
  /** Photos that are always proposed alone. */
  oneByOne: Set<string>;
}

/**
 * Groups all undated photo predictions in a folder into clean 1-click batch event/roll cards.
 */
export function predictBatchEventGroups(
  items: MediaMetadataDTO[],
  insights: Record<string, PhotoScanInsightDTO>,
  dismissedKeys: Set<string>,
  language: UILanguage,
  { withFolder, oneByOne }: PrintedDatesPolicy = { withFolder: new Set(), oneByOne: new Set() },
): BatchEventDateGroup[] {
  const byKey = new Map<
    string,
    {
      pred: PhotoDatePrediction;
      isOneByOne: boolean;
      items: MediaMetadataDTO[];
      dismissKeys: string[];
      rollPrefix: string | null;
      folderLabel: string;
    }
  >();

  for (const item of items) {
    if (item.mediaKind !== "photo" || item.isCloudEvicted || hasPhotoDate(item)) continue;
    if (withFolder?.has(item.filePath)) continue;
    const pred = predictDateForPhoto(item, items, insights[item.filePath], language, dismissedKeys);
    if (!pred || (pred.source === "ocr" && !withFolder)) continue;
    const isOneByOne = pred.source === "ocr" && oneByOne.has(item.filePath);

    const folderLabel = item.relativeFolder?.split("/").pop() || "";
    const rollPrefix = extractRollPrefix(item.filename);
    const groupKey = `${item.relativeFolder ?? ""}::${pred.source === "ocr" ? "ocr" : (rollPrefix ?? "")}::${pred.exifDateString}::${isOneByOne ? item.filePath : ""}`;

    const existing = byKey.get(groupKey);
    if (!existing) {
      byKey.set(groupKey, {
        pred,
        isOneByOne,
        items: [item],
        dismissKeys: [pred.dismissKey],
        rollPrefix,
        folderLabel,
      });
    } else {
      existing.items.push(item);
      existing.dismissKeys.push(pred.dismissKey);
      if (pred.confidence > existing.pred.confidence) {
        existing.pred = pred;
      }
    }
  }

  const t = getCatalog(language);
  const groups: BatchEventDateGroup[] = [];
  for (const [groupKey, entry] of byKey.entries()) {
    const titleParts: string[] = [];
    if (entry.pred.eventTitle) {
      titleParts.push(entry.pred.eventTitle);
    } else if (entry.folderLabel) {
      titleParts.push(entry.folderLabel);
    } else {
      titleParts.push(entry.pred.displayLabel);
    }
    if (entry.rollPrefix && !titleParts[0].toLowerCase().includes(entry.rollPrefix.toLowerCase())) {
      titleParts.push(fill(t.rollLabel, { roll: entry.rollPrefix }));
    }

    groups.push({
      groupID: `evt:${groupKey}`,
      title: titleParts.join(" · "),
      dateInputValue: entry.pred.dateInputValue,
      exifDateString: entry.pred.exifDateString,
      iptcDateString: entry.pred.iptcDateString,
      displayLabel: entry.pred.displayLabel,
      confidence: entry.pred.confidence,
      source: entry.pred.source,
      reason: entry.pred.reason,
      isOneByOne: entry.isOneByOne,
      filePaths: entry.items.map((i) => i.filePath),
      sampleItems: entry.items.slice(0, 4),
      dismissKeys: entry.dismissKeys,
    });
  }

  return groups.sort(
    (a, b) => b.confidence - a.confidence || b.filePaths.length - a.filePaths.length,
  );
}

/** The photos of one film roll, when some have a place and others miss it. */
export interface RollWithoutPlace {
  key: string;
  roll: string;
  filePaths: string[];
  /** A photo that has a place. */
  located: MediaMetadataDTO;
}

/** `settledPaths` are the photos that already receive the place of their event. */
export function findRollsWithoutPlace(
  items: MediaMetadataDTO[],
  settledPaths: Set<string>,
): RollWithoutPlace[] {
  const byRoll = new Map<string, { roll: string; items: MediaMetadataDTO[] }>();
  for (const item of items) {
    const roll = isLocalPhoto(item) ? extractRollPrefix(item.filename) : null;
    if (!roll || settledPaths.has(item.filePath)) continue;
    const key = rollKey(item, roll);
    const known = byRoll.get(key);
    if (known) known.items.push(item);
    else byRoll.set(key, { roll, items: [item] });
  }
  return Array.from(byRoll).flatMap(([key, { roll, items: photos }]) => {
    const located = photos.find(hasPhotoPlace);
    if (!located || photos.every(hasPhotoPlace)) return [];
    return { key, roll, located, filePaths: photos.map(({ filePath }) => filePath) };
  });
}

/**
 * Gives the place of a film roll to its other photos. `places` holds the answer of the core for
 * each roll. A roll that went to different places gets no suggestion.
 */
export function rollPlaceGroups(
  rolls: RollWithoutPlace[],
  places: Array<SharedPlaceDTO | null>,
  items: MediaMetadataDTO[],
  dismissedKeys: Set<string>,
  language: UILanguage,
): BatchRollPlaceGroup[] {
  const t = getCatalog(language);
  const byPath = new Map(items.map((item) => [item.filePath, item]));
  const groups = rolls.flatMap(({ key, roll, located }, number) => {
    const place = places[number];
    if (!place?.isSure) return [];
    const [choice] = place.choices;
    const filePaths = place.missing.filter((path) => !dismissedKeys.has(placeDismissKey(path)));
    const placeLabel = photoPlace(choice);
    if (filePaths.length === 0 || !placeLabel) return [];
    return {
      groupID: `place:${key}`,
      title: `${fill(t.rollLabel, { roll })} · ${placeLabel}`,
      placeLabel,
      patch: placePatch(choice),
      confidence: 89,
      reason: fill(t.reasonSameRoll, { roll, filename: located.filename }),
      filePaths,
      sampleItems: filePaths.slice(0, 4).flatMap((path) => byPath.get(path) ?? []),
      dismissKeys: filePaths.map(placeDismissKey),
    };
  });
  return groups.sort((a, b) => b.filePaths.length - a.filePaths.length);
}

/** No place is proposed for this photo with its folder again. */
export function placeDismissKey(filePath: string): string {
  return `pred_place:${filePath}`;
}

function formatPeopleClause(names: string[], t: TranslationCatalog): string {
  const [first, second, third] = names;
  if (names.length === 0) return "";
  if (names.length === 1) return fill(t.captionWithOne, { first });
  if (names.length === 2) return fill(t.captionWithTwo, { first, second });
  if (names.length === 3) return fill(t.captionWithThree, { first, second, third });
  return fill(t.captionWithMany, { first, second, count: names.length - 2 });
}

function detectScenePhrase(sceneTags: string[], language: UILanguage): string | null {
  if (!sceneTags || sceneTags.length === 0) return null;
  const tagSet = new Set(sceneTags.map((t) => t.toLowerCase().trim()));
  for (const entry of SCENE_CAPTION_PHRASES) {
    if (entry.tags.some((t) => tagSet.has(t))) {
      return language === "en" ? entry.en : entry.fr;
    }
  }
  return null;
}

/**
 * Composes a warm, 100% offline bilingual FR/EN souvenir caption suggestion combining
 * Vision scene tags, identified people, clean folder/event name, place, and date.
 * Strictly returns `null` if the photo already has a caption or lacks enough concrete signals.
 */
export function composeLocalPhotoCaption(
  item: MediaMetadataDTO,
  insight: PhotoScanInsightDTO | undefined,
  language: UILanguage,
  dismissedKeys?: Set<string>,
): LocalCaptionSuggestion | null {
  if (item.mediaKind !== "photo" || item.isCloudEvicted) return null;
  if (item.caption && item.caption.trim().length > 0) return null;

  const dismissKey = `ai_caption:${item.filePath}`;
  if (dismissedKeys?.has(dismissKey)) return null;

  const scenePhrase = detectScenePhrase(insight?.sceneTags ?? [], language);
  const eventTitle = extractCleanEventTitle(item.filename, item.relativeFolder);
  const t = getCatalog(language);
  const faceNames = (item.faceRegions ?? []).map((face) => face.name);
  const peopleClause = formatPeopleClause(uniqueNames([...faceNames, ...(item.people ?? [])]), t);
  const placeShort = item.sublocation?.trim() || item.city?.trim() || null;
  const dateText =
    formatExistingExifDate(item.captureDateRaw, language) ??
    extractDateHintFromText(stripExtension(item.filename), language, "filename")?.displayLabel ??
    extractDateHintFromText(item.relativeFolder?.split("/").pop() ?? "", language, "folder")
      ?.displayLabel ??
    null;

  // Count distinct informative signals so we never emit vague filler captions
  let signalCount = 0;
  if (scenePhrase) signalCount += 1;
  if (eventTitle) signalCount += 1;
  if (peopleClause) signalCount += 1;
  if (placeShort) signalCount += 1;
  if (dateText) signalCount += 1;

  if (signalCount < 2) {
    return null;
  }

  let lead: string;
  if (scenePhrase && eventTitle) {
    const foldedScene = removeAccents(scenePhrase).toLowerCase();
    const foldedEvent = removeAccents(eventTitle).toLowerCase();
    if (foldedEvent.includes(foldedScene) || foldedScene.includes(foldedEvent)) {
      lead = eventTitle;
    } else {
      lead = `${eventTitle}, ${scenePhrase.charAt(0).toLowerCase()}${scenePhrase.slice(1)}`;
    }
  } else if (scenePhrase) {
    lead = scenePhrase;
  } else if (eventTitle) {
    lead = eventTitle;
  } else if (peopleClause) {
    lead = fill(t.captionFamilyMoment, { people: peopleClause });
  } else {
    return null;
  }

  const head =
    peopleClause && !lead.toLowerCase().includes(peopleClause.toLowerCase())
      ? `${lead} ${peopleClause}`
      : lead;

  const tailParts: string[] = [];
  if (
    placeShort &&
    !removeAccents(head).toLowerCase().includes(removeAccents(placeShort).toLowerCase())
  ) {
    tailParts.push(placeShort);
  }
  if (
    dateText &&
    !removeAccents(head).toLowerCase().includes(removeAccents(dateText).toLowerCase())
  ) {
    tailParts.push(dateText);
  }

  const full = tailParts.length > 0 ? `${head}, ${tailParts.join(", ")}` : head;
  const cleanCaption = full.replace(/\s+/g, " ").trim();
  if (cleanCaption.length < 8) return null;

  const confidence = Math.min(90, 72 + signalCount * 4);
  return {
    filePath: item.filePath,
    caption: cleanCaption,
    confidence,
    dismissKey,
  };
}
