import { versoBridge } from "../bridge/client";
import { useLiveStatus } from "./useLiveStatus";

/** The model that describes photos. The person downloads it, and can give its space back. */
export function useDescriber() {
  const { status, error, isBusy, change } = useLiveStatus(
    "getDescriberStatus",
    ({ isDownloading }) => isDownloading,
  );

  return {
    status,
    problem: error ?? status?.problem ?? null,
    isBusy,
    download: () => change(() => versoBridge.invoke("downloadDescriber")),
    stopDownload: () => change(() => versoBridge.invoke("stopDescriberDownload")),
    remove: () => change(() => versoBridge.invoke("removeDescriber")),
  };
}

export type Describer = ReturnType<typeof useDescriber>;
