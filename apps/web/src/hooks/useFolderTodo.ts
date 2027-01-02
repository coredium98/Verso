import { useCallback, useMemo } from "react";
import { versoBridge } from "../bridge/client";
import type { Lives, MediaMetadataDTO } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { withPhotos } from "../utils/folderTodo";
import { isLocalPhoto } from "../utils/photoFields";
import { useAction } from "./useAction";
import { useAIIndexRevision } from "./useAIIndexRevision";
import { useFollowedAnswer } from "./useFollowedAnswer";
import { useLatest } from "./useLatest";
import type { TodoProgress } from "./useTodoProgress";

interface FolderTodoOptions {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  streamingMetadata: boolean;
  lives: Lives;
  progress: TodoProgress;
  onError: (message: string) => void;
}

/** What a folder asks from the person. The shared core finds it, orders it and counts it. */
export function useFolderTodo({
  ruleID,
  relativeSubfolderPath,
  items,
  streamingMetadata,
  lives,
  progress: { kept },
  onError,
}: FolderTodoOptions) {
  const revision = useAIIndexRevision();
  const onErrorRef = useLatest(onError);
  const folder = { ruleID, relativeSubfolderPath };
  const hasLocalPhotos = useMemo(() => items.some(isLocalPhoto), [items]);
  // While the photos are read, what they miss is not known yet.
  const isReady = hasLocalPhotos && !streamingMetadata;
  const { answer, refresh } = useFollowedAnswer(
    "findFolderTodo",
    isReady ? { ...folder, kept } : null,
    {
      scope: JSON.stringify(folder),
      change: useMemo(() => [items, lives, revision], [items, lives, revision]),
      onError: (error) => onErrorRef.current(errorMessage(error)),
    },
  );
  const todo = useMemo(() => answer && withPhotos(answer, items), [answer, items]);

  /** Hides suggestions, also the next time the app opens. */
  const dismiss = useCallback(
    async (keys: string[], completesLast = false) => {
      if (keys.length === 0) return;
      await versoBridge.invoke("dismissAISuggestions", { keys, completesLast });
      await refresh();
    },
    [refresh],
  );

  const { running, run } = useAction<"faces">(onError);
  return {
    /** `null` until it is known. */
    todo,
    refresh,
    dismiss,
    hasLocalPhotos,
    isReading: streamingMetadata || running !== null || (hasLocalPhotos && !todo),
    isFindingFaces: running !== null,
    /** Looks at the photos that the analysis did not reach yet. */
    findFaces: () =>
      run("faces", async () => {
        await versoBridge.invoke("analyzeFolderPeople", {
          ruleID,
          relativeSubfolderPath,
          forceIndex: true,
        });
        await refresh();
      }),
  };
}

export type FolderTodoFound = ReturnType<typeof useFolderTodo>;
