import { useCallback, useState } from "react";
import type { TranslationCatalog } from "../i18n/types";
import type { ApplyMetadataBatchResultDTO, MediaMetadataDTO } from "../types/domain";
import { describeEditFailure } from "../utils/photoEdits";

interface PhotoEditOutcomeOptions {
  t: TranslationCatalog;
  applyUpdatedItemsInPlace: (items: MediaMetadataDTO[]) => void;
  reload: (forceRefresh?: boolean) => Promise<void>;
  onStatusNotice: (message: string) => void;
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

  /** Returns `true` when every photo was saved. */
  const showEditOutcome = useCallback(
    async (result: ApplyMetadataBatchResultDTO, successNotice: string): Promise<boolean> => {
      setCanUndoMetadata(result.canUndoMetadata);
      const failure = describeEditFailure(result, t);
      if (failure) onError(failure);
      if (result.updatedCount > 0) {
        onStatusNotice(successNotice);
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

  return { canUndoMetadata, showEditOutcome };
}
