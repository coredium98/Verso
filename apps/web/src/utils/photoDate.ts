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

/** The date of a photo as a person reads it, or as it is when it is no day. */
export function formatExistingExifDate(
  exifDate: string | null | undefined,
  language: UILanguage,
): string | null {
  if (!exifDate) return null;
  const match = exifDate.match(/^(\d{4})[:-](\d{2})[:-](\d{2})/);
  if (!match) return exifDate;
  const [year, month, day] = match.slice(1).map(Number);
  if (!isDay(year, month, day)) return exifDate;
  if (language === "en") return `${MONTHS_EN[month - 1]} ${day}, ${year}`;
  return `${day === 1 ? "1er" : day} ${MONTHS_FR[month - 1]} ${year}`;
}
