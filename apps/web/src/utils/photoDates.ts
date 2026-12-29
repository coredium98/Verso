import type { BirthYears, MediaMetadataDTO } from "../types/domain";
import { photoPeople } from "./photoFields";

/** Why a photo cannot have been taken on its date. */
export type DateProblem =
  | { kind: "future" }
  | { kind: "tooOld" }
  | { kind: "unreadable" }
  | { kind: "beforeBirth"; name: string; birthYear: number };

/** The first photo of all was taken in this decade. The core uses the same year. */
const FIRST_YEAR = 1820;

/** The date is certainly wrong: a doubt is not enough. Nothing for a photo without a date. */
export function dateProblem(
  photo: MediaMetadataDTO,
  birthYears: BirthYears,
  now = new Date(),
): DateProblem | null {
  const raw = photo.captureDateRaw?.trim();
  if (!raw) return null;
  // Some files only have a year, or a year and a month.
  const [, year, month = "01", day = "01"] =
    raw.match(/^(\d{4})(?:[:/-](\d{2})(?:[:/-](\d{2}))?)?/) ?? [];
  if (!year || !isDay(Number(year), Number(month), Number(day))) return { kind: "unreadable" };
  if (Number(year) < FIRST_YEAR) return { kind: "tooOld" };
  // It can already be tomorrow where the photo was taken.
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (new Date(Number(year), Number(month) - 1, Number(day)) > tomorrow) return { kind: "future" };
  for (const name of photoPeople(photo)) {
    const birthYear = birthYears[name.toLowerCase()];
    if (birthYear && birthYear > Number(year)) return { kind: "beforeBirth", name, birthYear };
  }
  return null;
}

/** The 31st of February is no day. */
function isDay(year: number, month: number, day: number): boolean {
  const date = new Date(year, month - 1, day);
  return year > 0 && date.getMonth() === month - 1 && date.getDate() === day;
}
