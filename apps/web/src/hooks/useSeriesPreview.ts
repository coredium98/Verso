import { useEffect } from "react";
import { versoBridge } from "../bridge/client";
import type { SeriesActionPayload, SeriesActionPreviewDTO } from "../types/domain";
import { useScopedState } from "./useScopedState";

/** The new names that a change of series would give, while the person types. */
export function useSeriesPreview(
  ruleID: string,
  relativeSubfolderPath: string,
  isWanted: boolean,
  {
    mode,
    sourcePrefix,
    sourceSeparator,
    targetPrefix,
  }: Omit<SeriesActionPayload, "ruleID" | "relativeSubfolderPath">,
) {
  const [preview, setPreview] = useScopedState<SeriesActionPreviewDTO | null>(isWanted, null);

  useEffect(() => {
    if (!isWanted) return;
    let isCurrent = true;
    const show = (found: SeriesActionPreviewDTO | null) => {
      if (isCurrent) setPreview(found);
    };
    void versoBridge
      .invoke("previewSeriesAction", {
        ruleID,
        relativeSubfolderPath,
        mode,
        sourcePrefix,
        sourceSeparator,
        targetPrefix,
      })
      .then(show)
      .catch(() => show(null));
    return () => {
      isCurrent = false;
    };
  }, [
    isWanted,
    mode,
    relativeSubfolderPath,
    ruleID,
    setPreview,
    sourcePrefix,
    sourceSeparator,
    targetPrefix,
  ]);

  return preview;
}
