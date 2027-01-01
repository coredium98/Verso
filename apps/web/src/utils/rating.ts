import type { MediaMetadataDTO } from "../types/domain";

/** The other apps only know stars, so a favorite is a photo with all of them. */
export const MAX_STARS = 5;

export function photoRating(item: MediaMetadataDTO): number {
  return item.rating ?? 0;
}

export function isFavorite(item: MediaMetadataDTO): boolean {
  return photoRating(item) === MAX_STARS;
}

/** The stars that all of these photos have, or 0. */
export function commonRating(items: MediaMetadataDTO[]): number {
  const [first, ...others] = items.map(photoRating);
  return first !== undefined && others.every((rating) => rating === first) ? first : 0;
}

/** What the person chooses: a number of stars, or a favorite. The core keeps the stars from before. */
export type StarsChange = { rating: number } | { favorite: boolean };

/** Makes every photo a favorite, or none of them when they all are already. */
export function toggledFavorite(items: MediaMetadataDTO[]): StarsChange {
  return { favorite: !items.every(isFavorite) };
}

/** What a key does to the stars: 0 to 5, or a period for the favorites. */
export function starsForKey(event: KeyboardEvent, items: MediaMetadataDTO[]): StarsChange | null {
  if (event.ctrlKey || event.altKey || items.length === 0) return null;
  if (event.key === ".") return toggledFavorite(items);
  return /^[0-5]$/.test(event.key) ? { rating: Number(event.key) } : null;
}
