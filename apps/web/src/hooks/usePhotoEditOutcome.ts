import { useCallback, useState } from "react";
import { versoBridge } from "../bridge/client";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { ApplyMetadataBatchResultDTO, MediaMetadataDTO } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { describeEditFailure } from "../utils/photoEdits";

interface PhotoEditOutcomeOptions {
  t: TranslationCatalog;
  applyUpdatedItemsInPlace: (items: MediaMetadataDTO[]) => void;
  reload: (forceRefresh?: boolean) => Promise<void>;
  onStatusNotice: (message: string, canUndo?: boolean) => void;
  onError: (message: string) => void;
}

/** Shows the result of a photo edit the same way everywhere, partial failures included. */
export function usePhotoEditOutcome({
  t,
  applyUpdatedItemsInPlace,
  reload,
  onStatusNotice,
  onError,
}: PhotoEditOutcomeOptions) {
  const [canUndoMetadata, setCanUndoMetadata] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  /** Returns `true` when every photo was saved. */
  const showEditOutcome = useCallback(
    async (
      result: ApplyMetadataBatchResultDTO,
      successNotice: string,
      canUndo = true,
    ): Promise<boolean> => {
      setCanUndoMetadata(result.canUndoMetadata);
      const failure = describeEditFailure(result, t);
      if (failure) onError(failure);
      if (result.updatedCount > 0) {
        onStatusNotice(successNotice, canUndo && result.canUndoMetadata);
        if (result.updatedItems && result.updatedItems.length > 0) {
          applyUpdatedItemsInPlace(result.updatedItems);
        } else {
          await reload(true);
        }
      }
      return failure === null;
    },
    [applyUpdatedItemsInPlace, onError, onStatusNotice, reload, t],
  );

  /** Runs an edit and shows its result. Gives the result, or `null` when the command failed. */
  const runEdit = useCallback(
    async (
      edit: () => Promise<ApplyMetadataBatchResultDTO>,
      describe: (updatedCount: number) => string,
      canUndo = true,
    ): Promise<{ result: ApplyMetadataBatchResultDTO; allSaved: boolean } | null> => {
      setIsSaving(true);
      try {
        const result = await edit();
        const allSaved = await showEditOutcome(result, describe(result.updatedCount), canUndo);
        return { result, allSaved };
      } catch (error: unknown) {
        onError(errorMessage(error));
        return null;
      } finally {
        setIsSaving(false);
      }
    },
    [onError, showEditOutcome],
  );

  const undoMetadata = useCallback(
    () =>
      runEdit(
        () => versoBridge.invoke("undoMetadataBatch"),
        (count) => fill(t.undoMetadataNotice, { count }),
        false,
      ),
    [runEdit, t],
  );

  return { canUndoMetadata, isSaving, showEditOutcome, runEdit, undoMetadata };
}
