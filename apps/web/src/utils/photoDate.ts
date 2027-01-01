import type { UILanguage } from "../types/domain";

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

/** The 31st of February is no day. */
function isDay(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * The date of a photo as a person reads it, or as it is when it is no day.
 *
 * A photo cannot say that only its year is known. Verso then writes the first day at noon, and only
 * shows the year.
 */
export function formatExistingExifDate(
  exifDate: string | null | undefined,
  language: UILanguage,
): string | null {
  if (!exifDate) return null;
  const match = exifDate.match(/^(\d{4})(?:[:-](\d{2})(?:[:-](\d{2}))?)?(?!\d)/);
  if (!match) return exifDate;
  const [year, month, day] = match.slice(1).map((part = "01") => Number(part));
  if (!isDay(year, month, day)) return exifDate;
  const isVague = day === 1 && (match[3] === undefined || exifDate.endsWith("01 12:00:00"));
  if (isVague && month === 1) return match[1];
  if (isVague) return `${(language === "en" ? MONTHS_EN : MONTHS_FR)[month - 1]} ${year}`;
  if (language === "en") return `${MONTHS_EN[month - 1]} ${day}, ${year}`;
  return `${day === 1 ? "1er" : day} ${MONTHS_FR[month - 1]} ${year}`;
}
