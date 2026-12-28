import { fill } from "../i18n/fill";
import { getCatalog } from "../i18n";
import { foldText, pad2 } from "./text";

export type ParsedDatePrecision = "exact" | "monthYear" | "year" | "circa";

export interface ParsedDateResult {
  precision: ParsedDatePrecision;
  year: number;
  month?: number;
  day?: number;
  exifDateString: string;
  iptcDateString: string;
  /** Formatted human confirmation string (e.g. "12 septembre 1978" or "Vers 1978"). */
  displayLabel: string;
  /** Short badge label (e.g. "Date exacte", "Mois et année", "Année", "Approximatif"). */
  precisionLabel: string;
  /** Optional caption note for approximate dates if user left caption empty. */
  circaCaption?: string;
}

const MONTHS_FR = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

const MONTHS_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTH_ALIASES: Record<string, number> = {
  // French
  jan: 1,
  janv: 1,
  janvier: 1,
  fev: 2,
  fevr: 2,
  fevrier: 2,
  mar: 3,
  mars: 3,
  avr: 4,
  avril: 4,
  mai: 5,
  juin: 6,
  juil: 7,
  juill: 7,
  juillet: 7,
  aou: 8,
  aout: 8,
  sep: 9,
  sept: 9,
  septembre: 9,
  oct: 10,
  octobre: 10,
  nov: 11,
  novembre: 11,
  dec: 12,
  decembre: 12,
  // English
  january: 1,
  feb: 2,
  february: 2,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

const SEASON_ALIASES: Record<string, { month: number; labelFr: string; labelEn: string }> = {
  hiver: { month: 1, labelFr: "Hiver", labelEn: "Winter" },
  winter: { month: 1, labelFr: "Hiver", labelEn: "Winter" },
  printemps: { month: 4, labelFr: "Printemps", labelEn: "Spring" },
  spring: { month: 4, labelFr: "Printemps", labelEn: "Spring" },
  ete: { month: 7, labelFr: "Été", labelEn: "Summer" },
  summer: { month: 7, labelFr: "Été", labelEn: "Summer" },
  automne: { month: 10, labelFr: "Automne", labelEn: "Autumn" },
  autumn: { month: 10, labelFr: "Automne", labelEn: "Autumn" },
  fall: { month: 10, labelFr: "Automne", labelEn: "Fall" },
};

function normalizeText(input: string): string {
  return foldText(input).replace(/,/g, " ").replace(/\s+/g, " ").trim();
}

function isValidYear(y: number): boolean {
  return Number.isInteger(y) && y >= 1800 && y <= 2099;
}

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (!isValidYear(y) || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function monthName(m: number, language: "fr" | "en"): string {
  return language === "en" ? MONTHS_EN[m - 1] : MONTHS_FR[m - 1];
}

function fullDateLabel(y: number, m: number, d: number, language: "fr" | "en"): string {
  const month = monthName(m, language);
  return language === "en" ? `${month} ${d}, ${y}` : `${d === 1 ? "1er" : d} ${month} ${y}`;
}

function makeExact(
  y: number,
  m: number,
  d: number,
  language: "fr" | "en",
): ParsedDateResult | null {
  if (!isValidCalendarDate(y, m, d)) return null;
  const displayLabel = fullDateLabel(y, m, d, language);
  return {
    precision: "exact",
    year: y,
    month: m,
    day: d,
    exifDateString: `${y}:${pad2(m)}:${pad2(d)} 12:00:00`,
    iptcDateString: `${y}${pad2(m)}${pad2(d)}`,
    displayLabel,
    precisionLabel: getCatalog(language).datePrecisionExact,
  };
}

function makeMonthYear(y: number, m: number, language: "fr" | "en"): ParsedDateResult | null {
  if (!isValidYear(y) || m < 1 || m > 12) return null;
  const rawMonth = monthName(m, language);
  const capMonth = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1);
  return {
    precision: "monthYear",
    year: y,
    month: m,
    exifDateString: `${y}:${pad2(m)}:01 12:00:00`,
    iptcDateString: `${y}${pad2(m)}01`,
    displayLabel: `${capMonth} ${y}`,
    precisionLabel: getCatalog(language).datePrecisionMonth,
  };
}

function makeYear(y: number, circa: boolean, language: "fr" | "en"): ParsedDateResult | null {
  if (!isValidYear(y)) return null;
  if (circa) {
    const label = fill(getCatalog(language).dateCircaLabel, { year: y });
    return {
      precision: "circa",
      year: y,
      exifDateString: `${y}:01:01 12:00:00`,
      iptcDateString: `${y}0101`,
      displayLabel: label,
      precisionLabel: getCatalog(language).datePrecisionApproximate,
      circaCaption: label,
    };
  }
  return {
    precision: "year",
    year: y,
    exifDateString: `${y}:01:01 12:00:00`,
    iptcDateString: `${y}0101`,
    displayLabel: String(y),
    precisionLabel: getCatalog(language).datePrecisionYear,
  };
}

/**
 * Parses a single free-form date input in French or English into a structured EXIF/IPTC date.
 * Supports:
 * - Exact: "12 septembre 1978", "1er mai 1965", "September 12, 1978", "1978-09-12", "12/09/1978"
 * - Month + year: "juillet 1978", "juil. 1978", "07/1978", "1978-07", "July 1978"
 * - Year: "1978"
 * - Approximate: "vers 1978", "~1978", "environ 1978", "circa 1978", "été 1978", "années 1970", "1970s"
 */
export function parseNaturalDate(raw: string, language: "fr" | "en"): ParsedDateResult | null {
  const norm = normalizeText(raw);
  if (!norm) return null;

  // 1. Circa prefix ("vers 1978", "~1978", "environ 1978", "circa 1978", "ca. 1978", "c. 1978")
  const circaMatch = norm.match(/^(?:vers|environ|env\.?|circa|ca\.?|c\.?|~)\s*(\d{4})$/);
  if (circaMatch) {
    return makeYear(Number(circaMatch[1]), true, language);
  }

  // 2. Decade ("années 1970", "annees 70", "1970s")
  const decadeMatch = norm.match(/^(?:annees?\s+)?(\d{4})s?$/);
  if (decadeMatch && (norm.includes("annee") || norm.endsWith("s"))) {
    const base = Number(decadeMatch[1]);
    if (isValidYear(base) && base % 10 === 0) {
      const label = fill(getCatalog(language).dateDecadeLabel, { year: base });
      return {
        precision: "circa",
        year: base + 5,
        exifDateString: `${base + 5}:01:01 12:00:00`,
        iptcDateString: `${base + 5}0101`,
        displayLabel: label,
        precisionLabel: getCatalog(language).datePrecisionApproximate,
        circaCaption: label,
      };
    }
  }

  // 3. Season + year ("été 1978", "summer 1978")
  const seasonMatch = norm.match(/^([a-z]+)\s+(\d{4})$/);
  if (seasonMatch && SEASON_ALIASES[seasonMatch[1]]) {
    const season = SEASON_ALIASES[seasonMatch[1]];
    const y = Number(seasonMatch[2]);
    if (isValidYear(y)) {
      const label = `${language === "en" ? season.labelEn : season.labelFr} ${y}`;
      return {
        precision: "circa",
        year: y,
        month: season.month,
        exifDateString: `${y}:${pad2(season.month)}:01 12:00:00`,
        iptcDateString: `${y}${pad2(season.month)}01`,
        displayLabel: label,
        precisionLabel: getCatalog(language).datePrecisionApproximate,
        circaCaption: label,
      };
    }
  }

  // 4. Bare 4-digit year ("1978")
  if (/^\d{4}$/.test(norm)) {
    return makeYear(Number(norm), false, language);
  }

  // 5. ISO / YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const isoFull = norm.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoFull) {
    return makeExact(Number(isoFull[1]), Number(isoFull[2]), Number(isoFull[3]), language);
  }

  // 6. YYYY-MM or YYYY/MM
  const isoMonth = norm.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (isoMonth) {
    return makeMonthYear(Number(isoMonth[1]), Number(isoMonth[2]), language);
  }

  // 7. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmy = norm.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const y = Number(dmy[3]);
    // If first > 12 it is unambiguously day; if second > 12 it is MM/DD/YYYY; default to DD/MM/YYYY
    if (second > 12 && first <= 12) {
      return makeExact(y, first, second, language);
    }
    return makeExact(y, second, first, language);
  }

  // 8. MM/YYYY or MM-YYYY
  const my = norm.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (my) {
    return makeMonthYear(Number(my[2]), Number(my[1]), language);
  }

  // 9. "12 septembre 1978", "1er mai 1965", "le 12 sept. 1978"
  const frFull = norm.match(/^(?:le\s+)?(\d{1,2})(?:er|e|st|nd|rd|th)?\s+([a-z]+)\.?\s+(\d{4})$/);
  if (frFull) {
    const m = MONTH_ALIASES[frFull[2]];
    if (m) {
      return makeExact(Number(frFull[3]), m, Number(frFull[1]), language);
    }
  }

  // 10. "September 12 1978", "Sep. 12 1978"
  const enFull = norm.match(/^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s+(\d{4})$/);
  if (enFull) {
    const m = MONTH_ALIASES[enFull[1]];
    if (m) {
      return makeExact(Number(enFull[3]), m, Number(enFull[2]), language);
    }
  }

  // 11. "juillet 1978", "juil. 1978", "July 1978"
  const monthYearWords = norm.match(/^([a-z]+)\.?\s+(\d{4})$/);
  if (monthYearWords) {
    const m = MONTH_ALIASES[monthYearWords[1]];
    if (m) {
      return makeMonthYear(Number(monthYearWords[2]), m, language);
    }
  }

  return null;
}

/**
 * Formats an existing EXIF date string ("YYYY:MM:DD HH:MM:SS" or ISO) cleanly for display.
 */
export function formatExistingExifDate(
  exifDate: string | null | undefined,
  language: "fr" | "en",
): string | null {
  if (!exifDate) return null;
  const match = exifDate.match(/^(\d{4})[:-](\d{2})[:-](\d{2})/);
  if (!match) return exifDate;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!isValidCalendarDate(y, m, d)) return exifDate;
  return fullDateLabel(y, m, d, language);
}

/** The day of an EXIF date as "1978-07-12", or only its year when the rest is missing. */
export function isoFromExifDate(raw: string | null | undefined): string | null {
  const [, day, year] = raw?.trim().match(/^((\d{4})[:\-/]\d{2}[:\-/]\d{2})/) ?? [];
  if (day && year) return day.replace(/[:/]/g, "-");
  return raw?.trim().match(/^\d{4}/)?.[0] ?? null;
}
