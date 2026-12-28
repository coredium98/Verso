import { useCallback, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { MediaMetadataDTO, RenameRecordDTO } from "../types/domain";

/** The renamed photo chosen in the inspector, with its details. */
export function useActivitySelection(onError: (error: unknown) => void) {
  const [selectedID, setSelectedID] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<MediaMetadataDTO | null>(null);
  const requestedIDRef = useRef<string | null>(null);

  const select = async (record: RenameRecordDTO) => {
    setSelectedID(record.id);
    requestedIDRef.current = record.id;
    try {
      const found = await versoBridge.invoke("inspectMedia", { filePath: record.destinationPath });
      // A slower answer for a row selected before must not replace this one.
      if (requestedIDRef.current === record.id) setMetadata(found);
    } catch (error: unknown) {
      onError(error);
    }
  };

  const clear = useCallback(() => {
    setSelectedID(null);
    setMetadata(null);
  }, []);

  return { selectedID, metadata, select, clear };
}
