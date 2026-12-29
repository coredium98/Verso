import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import { useScopedState } from "./useScopedState";

/** Where the recording beside a photo is, if there is one. `version` changes when files change. */
export function usePhotoVoice(filePath: string | null, version: unknown) {
  const [voicePath, setVoicePath] = useScopedState<string | null>(filePath, null);
  const [recordings, setRecordings] = useState(0);

  useEffect(() => {
    if (!filePath) return;
    let isWanted = true;
    versoBridge
      .invoke("getPhotoVoice", { filePath })
      .then((voice) => {
        if (isWanted) setVoicePath(voice.path);
      })
      // Everything else about the photo still works.
      .catch(() => {});
    return () => {
      isWanted = false;
    };
  }, [filePath, recordings, setVoicePath, version]);

  return { voicePath, reload: () => setRecordings((count) => count + 1), recordings };
}
