import type { MediaMetadataDTO, PhotoScanInsightDTO, UILanguage } from "../types/domain";
import { matchesVisualOrOcrInsight } from "./visualConcepts";

export type SearchTokenKind = "person" | "place" | "year" | "month";

export interface SearchToken {
  id: string;
  kind: SearchTokenKind;
  /** Canonical matching value (e.g. "1984", "07", "Montreal", "Papa") */
  value: string;
  /** Display label shown in the pill */
  label: string;
}

export interface SearchSuggestion {
  kind: SearchTokenKind;
  value: string;
  label: string;
  count: number;
}

const MONTH_ALIASES: Array<{ month: number; fr: string; en: string; aliases: string[] }> = [
  { month: 1, fr: "Janvier", en: "January", aliases: ["janvier", "janv", "jan", "january"] },
  {
    month: 2,
    fr: "Février",
    en: "February",
    aliases: ["fevrier", "fevr", "fev", "february", "feb"],
  },
  { month: 3, fr: "Mars", en: "March", aliases: ["mars", "mar", "march"] },
  { month: 4, fr: "Avril", en: "April", aliases: ["avril", "avr", "april", "apr"] },
  { month: 5, fr: "Mai", en: "May", aliases: ["mai", "may"] },
  { month: 6, fr: "Juin", en: "June", aliases: ["juin", "june", "jun"] },
  { month: 7, fr: "Juillet", en: "July", aliases: ["juillet", "juil", "july", "jul"] },
  { month: 8, fr: "Août", en: "August", aliases: ["aout", "august", "aug"] },
  {
    month: 9,
    fr: "Septembre",
    en: "September",
    aliases: ["septembre", "sept", "sep", "september"],
  },
  { month: 10, fr: "Octobre", en: "October", aliases: ["octobre", "oct", "october"] },
  { month: 11, fr: "Novembre", en: "November", aliases: ["novembre", "nov", "november"] },
  { month: 12, fr: "Décembre", en: "December", aliases: ["decembre", "dec", "december"] },
];

export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function extractYearAndMonth(captureDateRaw: string | null | undefined): {
  year: string | null;
  month: number | null;
} {
  if (!captureDateRaw) return { year: null, month: null };
  const match = captureDateRaw.match(/^(\d{4})[:\-/](\d{2})/);
  if (!match) {
    const yearOnly = captureDateRaw.match(/^(\d{4})/);
    return { year: yearOnly ? yearOnly[1] : null, month: null };
  }
  const year = match[1];
  const monthNum = Number.parseInt(match[2], 10);
  const month = monthNum >= 1 && monthNum <= 12 ? monthNum : null;
  return { year, month };
}

export function getMonthLabel(month: number, language: UILanguage): string {
  const entry = MONTH_ALIASES.find((m) => m.month === month);
  if (!entry) return String(month).padStart(2, "0");
  return language === "fr" ? entry.fr : entry.en;
}

export function resolveMonthNumber(term: string): number | null {
  const norm = normalizeSearchText(term);
  if (!norm) return null;
  for (const entry of MONTH_ALIASES) {
    if (
      entry.aliases.some((alias) => alias === norm || (norm.length >= 3 && alias.startsWith(norm)))
    ) {
      return entry.month;
    }
  }
  return null;
}

function getItemPeople(item: MediaMetadataDTO): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const p of item.people ?? []) {
    const t = p.trim();
    const key = normalizeSearchText(t);
    if (t && !seen.has(key)) {
      seen.add(key);
      names.push(t);
    }
  }
  for (const f of item.faceRegions ?? []) {
    const t = f.name.trim();
    const key = normalizeSearchText(t);
    if (t && !seen.has(key)) {
      seen.add(key);
      names.push(t);
    }
  }
  return names;
}

function getItemPlaceParts(item: MediaMetadataDTO): string[] {
  return [item.sublocation, item.city, item.state, item.country].filter((v): v is string =>
    Boolean(v && v.trim().length > 0),
  );
}

function matchesToken(item: MediaMetadataDTO, token: SearchToken): boolean {
  const { year, month } = extractYearAndMonth(item.captureDateRaw);
  const normVal = normalizeSearchText(token.value);

  switch (token.kind) {
    case "person": {
      const people = getItemPeople(item);
      return people.some((p) => normalizeSearchText(p).includes(normVal));
    }
    case "place": {
      const placeJoined = normalizeSearchText(getItemPlaceParts(item).join(" "));
      return placeJoined.includes(normVal);
    }
    case "year":
      return year === token.value;
    case "month": {
      const targetMonth = Number.parseInt(token.value, 10);
      return month !== null && month === targetMonth;
    }
  }
}

function matchesFreeTerm(
  item: MediaMetadataDTO,
  rawTerm: string,
  scanInsights?: Record<string, PhotoScanInsightDTO>,
): boolean {
  const norm = normalizeSearchText(rawTerm);
  if (!norm) return true;

  const { year, month } = extractYearAndMonth(item.captureDateRaw);

  // Check YYYY-MM or MM/YYYY patterns
  const ymMatch = norm.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ymMatch) {
    return year === ymMatch[1] && month === Number.parseInt(ymMatch[2], 10);
  }
  const myMatch = norm.match(/^(\d{1,2})[-/](\d{4})$/);
  if (myMatch) {
    return year === myMatch[2] && month === Number.parseInt(myMatch[1], 10);
  }

  // Exact 4-digit year match (also allow matching filename/caption if it contains the year)
  if (/^\d{4}$/.test(norm)) {
    if (year === norm) return true;
  }

  // Month name match (FR & EN, full or prefix >= 3 chars)
  const matchedMonth = resolveMonthNumber(norm);
  if (matchedMonth !== null && month === matchedMonth) {
    return true;
  }

  // People
  const people = getItemPeople(item);
  if (people.some((p) => normalizeSearchText(p).includes(norm))) {
    return true;
  }

  // Places
  const places = getItemPlaceParts(item);
  if (places.some((p) => normalizeSearchText(p).includes(norm))) {
    return true;
  }

  // Filename, subfolder, caption
  if (normalizeSearchText(item.filename).includes(norm)) return true;
  if (item.relativeFolder && normalizeSearchText(item.relativeFolder).includes(norm)) return true;
  if (item.caption && normalizeSearchText(item.caption).includes(norm)) return true;

  // On-device visual scene tags (1,303 concepts) + OCR text
  if (scanInsights && matchesVisualOrOcrInsight(scanInsights[item.filePath], norm)) {
    return true;
  }

  return false;
}

export function filterMediaBySearch(
  items: MediaMetadataDTO[],
  query: string,
  tokens: SearchToken[],
  scanInsights?: Record<string, PhotoScanInsightDTO>,
): MediaMetadataDTO[] {
  const trimmed = query.trim();
  if (!trimmed && tokens.length === 0) return items;

  const freeTerms = trimmed
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  return items.filter((item) => {
    for (const token of tokens) {
      if (!matchesToken(item, token)) return false;
    }
    for (const term of freeTerms) {
      if (!matchesFreeTerm(item, term, scanInsights)) return false;
    }
    return true;
  });
}

export function buildSmartSuggestions(
  items: MediaMetadataDTO[],
  query: string,
  existingTokens: SearchToken[],
  language: UILanguage,
  limit = 8,
): SearchSuggestion[] {
  const normQuery = normalizeSearchText(query);
  const existingKeys = new Set(
    existingTokens.map((t) => `${t.kind}:${normalizeSearchText(t.value)}`),
  );

  const peopleCounts = new Map<string, { label: string; count: number }>();
  const placeCounts = new Map<string, { label: string; count: number }>();
  const yearCounts = new Map<string, number>();
  const monthCounts = new Map<number, number>();

  for (const item of items) {
    for (const person of getItemPeople(item)) {
      const key = normalizeSearchText(person);
      const entry = peopleCounts.get(key);
      if (entry) {
        entry.count += 1;
      } else {
        peopleCounts.set(key, { label: person, count: 1 });
      }
    }

    const placePrimary = item.sublocation?.trim() || item.city?.trim() || item.country?.trim();
    if (placePrimary) {
      const key = normalizeSearchText(placePrimary);
      const entry = placeCounts.get(key);
      if (entry) {
        entry.count += 1;
      } else {
        placeCounts.set(key, { label: placePrimary, count: 1 });
      }
    }

    const { year, month } = extractYearAndMonth(item.captureDateRaw);
    if (year) {
      yearCounts.set(year, (yearCounts.get(year) ?? 0) + 1);
    }
    if (month !== null) {
      monthCounts.set(month, (monthCounts.get(month) ?? 0) + 1);
    }
  }

  const candidates: SearchSuggestion[] = [];

  for (const [key, entry] of peopleCounts.entries()) {
    if (existingKeys.has(`person:${key}`)) continue;
    if (!normQuery || key.includes(normQuery)) {
      candidates.push({
        kind: "person",
        value: entry.label,
        label: entry.label,
        count: entry.count,
      });
    }
  }

  for (const [key, entry] of placeCounts.entries()) {
    if (existingKeys.has(`place:${key}`)) continue;
    if (!normQuery || key.includes(normQuery)) {
      candidates.push({
        kind: "place",
        value: entry.label,
        label: entry.label,
        count: entry.count,
      });
    }
  }

  for (const [year, count] of yearCounts.entries()) {
    if (existingKeys.has(`year:${year}`)) continue;
    if (!normQuery || year.includes(normQuery)) {
      candidates.push({
        kind: "year",
        value: year,
        label: year,
        count,
      });
    }
  }

  for (const [month, count] of monthCounts.entries()) {
    const val = String(month).padStart(2, "0");
    if (existingKeys.has(`month:${val}`)) continue;
    const label = getMonthLabel(month, language);
    const entry = MONTH_ALIASES.find((m) => m.month === month);
    const matchesQuery =
      !normQuery ||
      normalizeSearchText(label).includes(normQuery) ||
      Boolean(entry?.aliases.some((a) => a.startsWith(normQuery)));
    if (matchesQuery) {
      candidates.push({
        kind: "month",
        value: val,
        label,
        count,
      });
    }
  }

  candidates.sort((a, b) => {
    // Prefer prefix matches when a query is present, then highest photo count
    if (normQuery) {
      const aStarts = normalizeSearchText(a.label).startsWith(normQuery) ? 1 : 0;
      const bStarts = normalizeSearchText(b.label).startsWith(normQuery) ? 1 : 0;
      if (aStarts !== bStarts) return bStarts - aStarts;
    }
    return b.count - a.count || a.label.localeCompare(b.label);
  });

  return candidates.slice(0, limit);
}
