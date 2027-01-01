import type { FolderSummaryDTO, MediaMetadataDTO } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { useFollowedAnswer } from "./useFollowedAnswer";

const NOTHING: FolderSummaryDTO = {
  photoCount: 0,
  withDate: 0,
  withPlace: 0,
  withPeople: 0,
  withStory: 0,
  years: [],
  decades: [],
  places: [],
  people: [],
  map: [],
};

/** What a folder holds: who, when, where. The shared core counts it each time a photo changes. */
export function useFolderSummary(
  folder: { ruleID: string; relativeSubfolderPath: string | null },
  items: MediaMetadataDTO[],
  onError: (message: string) => void,
): FolderSummaryDTO {
  const { answer } = useFollowedAnswer("summarizeFolder", folder, {
    scope: JSON.stringify(folder),
    change: items,
    onError: (error) => onError(errorMessage(error)),
  });
  // The photos are on screen before the first answer.
  return answer ?? { ...NOTHING, photoCount: items.length };
}
