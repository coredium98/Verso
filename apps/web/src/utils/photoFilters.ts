import type { MediaMetadataDTO, PhotoFilterID } from "../types/domain";
import { hasPhotoDate, hasPhotoPlace, isPhotoIncomplete } from "./photoFields";
import { isFavorite } from "./rating";

export const PHOTO_FILTERS: Record<PhotoFilterID, (item: MediaMetadataDTO) => boolean> = {
  all: () => true,
  missingDate: (item) => !hasPhotoDate(item),
  missingPlace: (item) => !hasPhotoPlace(item),
  incomplete: isPhotoIncomplete,
  favorites: isFavorite,
};
