import { useMemo } from "react";
import type { MediaMetadataDTO, PhotoScanInsightDTO, UILanguage } from "../types/domain";
import {
  composeLocalPhotoCaption,
  predictBatchEventGroups,
  findRollsWithoutPlace,
  rollPlaceGroups,
  type PrintedDatesPolicy,
} from "../utils/aiPredictions";
import { hasPhotoCaption, isLocalPhoto } from "../utils/photoFields";
import type { FaceGroup } from "./usePeopleAnalysis";
import type { ScanInsights } from "./useScanInsights";
import { useSharedPlaces } from "./useSharedPlaces";

/** From this confidence, a suggestion can be accepted with all the others in one click. */
const SAFE_CONFIDENCE = 88;
/** The text on the back was written by someone: it is more certain than a composed caption. */
const TEXT_ON_BACK_CONFIDENCE = 92;

export interface CaptionSuggestion {
  photo: MediaMetadataDTO;
  caption: string;
  confidence: number;
  isTextOnBack: boolean;
  dismissKey: string;
}

export interface RotationGroup {
  degrees: number;
  photos: MediaMetadataDTO[];
}

export interface FadedPhoto {
  photo: MediaMetadataDTO;
  cast: string;
}

interface ReviewSuggestionsOptions {
  items: MediaMetadataDTO[];
  faceGroups: FaceGroup[];
  insights: ScanInsights;
  dismissedKeys: Set<string>;
  /** Photos that can receive the place of their event. */
  eventPlacedPaths: Set<string>;
  printedDates: PrintedDatesPolicy;
  language: UILanguage;
}

function isSafe({ confidence }: { confidence: number }): boolean {
  return confidence >= SAFE_CONFIDENCE;
}

/** Copies made by the app must not be suggested again. */
function isDerivedCopy({ filename }: MediaMetadataDTO): boolean {
  return /_restored|_crop_/i.test(filename);
}

function suggestCaption(
  photo: MediaMetadataDTO,
  insight: PhotoScanInsightDTO | undefined,
  dismissedKeys: Set<string>,
  language: UILanguage,
): CaptionSuggestion | null {
  const textKey = `ocr_story:${photo.filePath}`;
  if (insight?.suggestedStoryText && !dismissedKeys.has(textKey)) {
    return {
      photo,
      caption: insight.suggestedStoryText,
      confidence: TEXT_ON_BACK_CONFIDENCE,
      isTextOnBack: true,
      dismissKey: textKey,
    };
  }
  const composed = composeLocalPhotoCaption(photo, insight, language, dismissedKeys);
  return composed && { ...composed, photo, isTextOnBack: false };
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
export function useReviewSuggestions(options: ReviewSuggestionsOptions) {
  const { items, faceGroups, insights, dismissedKeys, eventPlacedPaths, printedDates, language } =
    options;
  const rolls = useMemo(
    () => findRollsWithoutPlace(items, eventPlacedPaths),
    [eventPlacedPaths, items],
  );
  const rollPlaces = useSharedPlaces(
    useMemo(() => rolls.map(({ filePaths }) => filePaths), [rolls]),
  );

  const found = useMemo(() => {
    const photos = items.filter(isLocalPhoto);
    return {
      dates: predictBatchEventGroups(items, insights, dismissedKeys, language, printedDates),
      places: rollPlaceGroups(rolls, rollPlaces ?? [], items, dismissedKeys, language),
      captions: photos.flatMap((photo) => {
        if (hasPhotoCaption(photo)) return [];
        return suggestCaption(photo, insights[photo.filePath], dismissedKeys, language) ?? [];
      }),
      rotations: groupRotations(photos, insights, dismissedKeys),
      faded: findFaded(photos, insights, dismissedKeys),
    };
  }, [dismissedKeys, insights, items, language, printedDates, rollPlaces, rolls]);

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
    const dates = found.dates.filter((group) => isSafe(group) && !group.isOneByOne);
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
