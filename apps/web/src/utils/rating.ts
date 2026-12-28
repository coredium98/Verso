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

/** Makes every photo a favorite, or none of them when they all are already. */
export function toggledFavorite(items: MediaMetadataDTO[]): number {
  return items.every(isFavorite) ? 0 : MAX_STARS;
}

/** What a key does to the stars: 0 to 5, or a period for the favorites, like in Apple Photos. */
export function ratingForKey(event: KeyboardEvent, items: MediaMetadataDTO[]): number | null {
  if (event.metaKey || event.ctrlKey || event.altKey || items.length === 0) return null;
  if (event.key === ".") return toggledFavorite(items);
  return /^[0-5]$/.test(event.key) ? Number(event.key) : null;
}
