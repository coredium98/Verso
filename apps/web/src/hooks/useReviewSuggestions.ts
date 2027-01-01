import { useMemo } from "react";
import type {
  CaptionSuggestionDTO,
  DateGroupDTO,
  MediaMetadataDTO,
  PlaceGroupDTO,
} from "../types/domain";
import { hasPhotoCaption, hasPhotoDate, hasPhotoPlace, isLocalPhoto } from "../utils/photoFields";
import { PAUSE_BETWEEN_PHOTOS_MS, useAnswer } from "./useAnswer";
import type { FolderFindingsOptions } from "./useFolderFindings";
import type { FaceGroup } from "./usePeopleAnalysis";
import type { PrintedDatesFolder } from "./usePrintedDates";
import type { ScanInsights } from "./useScanInsights";

/** From this confidence, a suggestion can be accepted with all the others in one click. */
const SAFE_CONFIDENCE = 88;

/** The photos of a group that still miss what is proposed. */
type WithPhotos<T> = T & { photos: MediaMetadataDTO[] };
export type DateGroup = WithPhotos<DateGroupDTO>;
export type PlaceGroup = WithPhotos<PlaceGroupDTO>;

export interface CaptionSuggestion extends CaptionSuggestionDTO {
  photo: MediaMetadataDTO;
}

export interface RotationGroup {
  degrees: number;
  photos: MediaMetadataDTO[];
}

export interface FadedPhoto {
  photo: MediaMetadataDTO;
  cast: string;
}

interface ReviewSuggestionsOptions extends FolderFindingsOptions {
  faceGroups: FaceGroup[];
  insights: ScanInsights;
  dismissedKeys: Set<string>;
  /** Photos that can receive the place of their event. */
  eventPlacedPaths: Set<string>;
  /** What the person said of the printed dates changes which ones are left. */
  printedDates: PrintedDatesFolder[];
}

function isSafe({ confidence }: { confidence: number }): boolean {
  return confidence >= SAFE_CONFIDENCE;
}

/** Copies made by the app must not be suggested again. */
function isDerivedCopy({ filename }: MediaMetadataDTO): boolean {
  return /_restored|_crop_/i.test(filename);
}

function groupRotations(
  photos: MediaMetadataDTO[],
  insights: ScanInsights,
  dismissedKeys: Set<string>,
): RotationGroup[] {
  const byAngle = new Map<number, MediaMetadataDTO[]>();
  for (const photo of photos) {
    const degrees = insights[photo.filePath]?.suggestedRotationDeg ?? 0;
    if (![90, 180, 270].includes(degrees)) continue;
    if (dismissedKeys.has(`rotation:${photo.filePath}`)) continue;
    byAngle.set(degrees, [...(byAngle.get(degrees) ?? []), photo]);
  }
  return Array.from(byAngle, ([degrees, group]) => ({ degrees, photos: group })).sort(
    (a, b) => b.photos.length - a.photos.length,
  );
}

function findFaded(
  photos: MediaMetadataDTO[],
  insights: ScanInsights,
  dismissedKeys: Set<string>,
): FadedPhoto[] {
  return photos.flatMap((photo) => {
    const cast = insights[photo.filePath]?.detectedColorCast;
    const isFaded = cast === "warm_yellow" || cast === "magenta" || cast === "faded";
    if (!isFaded || isDerivedCopy(photo)) return [];
    return dismissedKeys.has(`color_cast:${photo.filePath}`) ? [] : [{ photo, cast }];
  });
}

/** Everything the app found in a folder and that waits for the person. */
export function useReviewSuggestions({
  ruleID,
  relativeSubfolderPath,
  items,
  streamingMetadata,
  faceGroups,
  insights,
  dismissedKeys,
  eventPlacedPaths,
  printedDates,
}: ReviewSuggestionsOptions) {
  const { answer } = useAnswer(
    "suggestFolderDetails",
    streamingMetadata
      ? null
      : { ruleID, relativeSubfolderPath, placedWithEvent: Array.from(eventPlacedPaths) },
    {
      scope: `${ruleID}::${relativeSubfolderPath ?? ""}`,
      change: useMemo(
        () => [items, insights, dismissedKeys, printedDates],
        [dismissedKeys, insights, items, printedDates],
      ),
      pauseMs: PAUSE_BETWEEN_PHOTOS_MS,
    },
  );

  const found = useMemo(() => {
    const byPath = new Map(items.map((item) => [item.filePath, item]));
    // What was just saved or refused leaves at once, before the next answer.
    const stillOpen = <T extends { filePaths: string[]; dismissKeys: string[] }>(
      groups: T[] | undefined,
      isFilled: (photo: MediaMetadataDTO) => boolean,
    ): WithPhotos<T>[] =>
      (groups ?? [])
        .filter(({ dismissKeys }) => !dismissKeys.some((key) => dismissedKeys.has(key)))
        .map((group) => {
          const photos = group.filePaths
            .flatMap((path) => byPath.get(path) ?? [])
            .filter((photo) => !isFilled(photo));
          return { ...group, photos, filePaths: photos.map(({ filePath }) => filePath) };
        })
        .filter(({ photos }) => photos.length > 0);
    const local = items.filter(isLocalPhoto);
    return {
      dates: stillOpen(answer?.dates, hasPhotoDate),
      places: stillOpen(answer?.places, hasPhotoPlace),
      captions: (answer?.captions ?? []).flatMap((entry): CaptionSuggestion[] => {
        const photo = byPath.get(entry.filePath);
        const isOpen = photo && !hasPhotoCaption(photo) && !dismissedKeys.has(entry.dismissKey);
        return isOpen ? [{ ...entry, photo }] : [];
      }),
      rotations: groupRotations(local, insights, dismissedKeys),
      faded: findFaded(local, insights, dismissedKeys),
    };
  }, [answer, dismissedKeys, insights, items]);

  const safe = useMemo(() => {
    const faces = faceGroups.flatMap(({ personName, faces: inGroup }) =>
      personName === null
        ? []
        : inGroup
            .filter(({ scorePct }) => scorePct >= SAFE_CONFIDENCE)
            .map(({ filePath, faceRegion }) => ({
              filePath,
              faceRegion: { ...faceRegion, name: personName },
            })),
    );
    const dates = found.dates.filter((group) => isSafe(group.date) && !group.isOneByOne);
    const places = found.places.filter(isSafe);
    const captions = found.captions.filter((entry) => entry.isTextOnBack && isSafe(entry));
    const inGroups = [...dates, ...places].reduce((sum, group) => sum + group.filePaths.length, 0);
    return { faces, dates, places, captions, count: faces.length + inGroups + captions.length };
  }, [faceGroups, found]);

  return {
    ...found,
    /** What can be accepted in one click, with the faces of people who already have a name. */
    safe,
  };
}

export type ReviewSuggestions = ReturnType<typeof useReviewSuggestions>;
