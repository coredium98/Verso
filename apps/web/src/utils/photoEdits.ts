import type { TranslationCatalog } from "../i18n/types";
import type {
  ApplyMetadataBatchResultDTO,
  MediaMetadataPatchDTO,
  PhotoEditErrorCode,
} from "../types/domain";
import type { PlaceFields } from "./photoFields";

function reasonFor(code: PhotoEditErrorCode, t: TranslationCatalog): string {
  const reasons: Record<PhotoEditErrorCode, string> = {
    toolMissing: t.photoEditErrorToolMissing,
    toolFailed: t.photoEditErrorToolFailed,
    fileMissing: t.photoEditErrorFileMissing,
    fileLocked: t.photoEditErrorFileLocked,
    fileUnreadable: t.photoEditErrorFileUnreadable,
    changedElsewhere: t.photoEditErrorChangedElsewhere,
    writeFailed: t.photoEditErrorWriteFailed,
    verificationFailed: t.photoEditErrorVerificationFailed,
    rotationUnsupported: t.photoEditErrorRotationUnsupported,
    invalidValue: t.photoEditErrorInvalidValue,
    historyUnavailable: t.photoEditErrorHistoryUnavailable,
  };
  return reasons[code];
}

/** Text to show when some photos were not changed, or `null` when everything was saved. */
export function describeEditFailure(
  result: ApplyMetadataBatchResultDTO,
  t: TranslationCatalog,
): string | null {
  if (result.failedCount === 0 && !result.firstError) return null;
  const reason = result.firstErrorCode
    ? reasonFor(result.firstErrorCode, t)
    : (result.firstError ?? "");
  if (result.failedCount === 0) return reason;
  return t.photoEditFailedNotice
    .replace("{count}", String(result.failedCount))
    .replace("{reason}", reason);
}

/** Gives the place of a photo to others. */
export function placePatch({
  gps,
  city,
  state,
  country,
  sublocation,
}: PlaceFields | MediaMetadataPatchDTO): MediaMetadataPatchDTO {
  return {
    ...(gps && { gps }),
    ...(city && { city }),
    ...(state && { state }),
    ...(country && { country }),
    ...(sublocation && { sublocation }),
  };
}

/** Adds up the results of several requests that form one user action. */
export function mergeEditResults(
  results: ApplyMetadataBatchResultDTO[],
): ApplyMetadataBatchResultDTO {
  const failed = results.find((result) => result.firstError);
  return {
    updatedCount: results.reduce((sum, result) => sum + result.updatedCount, 0),
    failedCount: results.reduce((sum, result) => sum + result.failedCount, 0),
    firstError: failed?.firstError ?? null,
    firstErrorCode: failed?.firstErrorCode ?? null,
    canUndoMetadata: results.some((result) => result.canUndoMetadata),
    updatedItems: results.flatMap((result) => result.updatedItems ?? []),
  };
}
