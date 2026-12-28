import { useCallback, useEffect, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { AppSnapshot, MediaMetadataDTO } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { useLatest } from "./useLatest";
import { useChange } from "./useScopedState";

interface CachedScopeEntry {
  items: MediaMetadataDTO[];
  streaming: boolean;
}

/** Module-level shared store so switching between Overview, Photos Studio, and Organization tabs is 0 ms. */
const mediaScopeCache = new Map<string, CachedScopeEntry>();
/** Grows each time cached folders are dropped. */
let mediaCacheVersion = 0;
const invalidationListeners = new Set<(ruleID: string | null) => void>();
const patchListeners = new Set<(updatedItems: MediaMetadataDTO[]) => void>();
let lastSeenFiles: string | undefined;
let snapshotSubInitialized = false;

/** Changes when Verso renamed files, or when files came or left on the disk. */
function describeFiles(snapshot: AppSnapshot): string {
  const folders = snapshot.rules.map((rule) => [
    rule.id,
    rule.filesKey,
    (rule.discoveredSubfolders ?? []).map((folder) => [folder.relativePath, folder.filesKey]),
  ]);
  const albums = snapshot.albums.map((album) => [album.id, album.filesKey]);
  return JSON.stringify([snapshot.recentActivity[0]?.id, folders, albums]);
}

/** Reads the lists again when a state, pushed or answered by a command, has other files. */
export function followFiles(snapshot: AppSnapshot): void {
  const files = describeFiles(snapshot);
  // The first snapshot counts too: nothing says that the lists shown are as recent.
  if (files === lastSeenFiles) return;
  lastSeenFiles = files;
  clearAllMediaScopeCaches();
  for (const listener of invalidationListeners) {
    listener(null);
  }
}

function ensureSnapshotInvalidationSubscription() {
  if (snapshotSubInitialized) return;
  snapshotSubInitialized = true;
  versoBridge.subscribe(followFiles);
}

function makeScopeKey(ruleID: string, subfolderPath: string | null): string {
  return `${ruleID}::${subfolderPath ?? "*"}`;
}

export function clearMediaScopeCacheForRule(ruleID: string): void {
  mediaCacheVersion += 1;
  const prefix = `${ruleID}::`;
  for (const key of Array.from(mediaScopeCache.keys())) {
    if (key.startsWith(prefix)) {
      mediaScopeCache.delete(key);
    }
  }
  for (const listener of invalidationListeners) {
    listener(ruleID);
  }
}

export function clearAllMediaScopeCaches(): void {
  mediaCacheVersion += 1;
  mediaScopeCache.clear();
}

export function patchCachedMediaItems(updatedItems: MediaMetadataDTO[]): void {
  if (updatedItems.length === 0) return;
  const byPath = new Map(updatedItems.map((item) => [item.filePath, item]));

  for (const [key, entry] of mediaScopeCache.entries()) {
    let touched = false;
    const nextItems = entry.items.map((existing) => {
      const replacement = byPath.get(existing.filePath);
      if (!replacement) return existing;
      touched = true;
      return {
        ...replacement,
        relativeFolder: existing.relativeFolder ?? replacement.relativeFolder,
      };
    });
    if (touched) {
      const stillPending = nextItems.some((i) => i.metadataLoaded === false);
      mediaScopeCache.set(key, {
        items: nextItems,
        streaming: entry.streaming && stillPending,
      });
    }
  }
}

/** Shows edited photos in every mounted view, without reading the folder again. */
export function publishUpdatedMediaItems(updatedItems: MediaMetadataDTO[]): void {
  patchCachedMediaItems(updatedItems);
  for (const listener of patchListeners) {
    listener(updatedItems);
  }
}

const isComplete = (items: MediaMetadataDTO[]) =>
  items.every((item) => item.metadataLoaded !== false);

export function useFolderMedia(
  ruleID: string,
  relativeSubfolderPath: string | null,
  onError: (msg: string) => void,
) {
  ensureSnapshotInvalidationSubscription();

  const scopeKey = makeScopeKey(ruleID, relativeSubfolderPath);
  const initialCached = mediaScopeCache.get(scopeKey);

  const [items, setItems] = useState<MediaMetadataDTO[]>(() => initialCached?.items ?? []);
  const [loading, setLoading] = useState<boolean>(() => !initialCached);
  const [streamingMetadata, setStreamingMetadata] = useState<boolean>(
    () => initialCached?.streaming ?? false,
  );

  const activeScopeKeyRef = useLatest(scopeKey);
  const onErrorRef = useLatest(onError);
  const requestSeqRef = useRef<number>(0);

  useChange(scopeKey, () => {
    const cached = mediaScopeCache.get(scopeKey);
    setItems(cached?.items ?? []);
    setLoading(!cached);
    setStreamingMetadata(cached?.streaming ?? false);
  });

  const read = useCallback(() => {
    const seq = ++requestSeqRef.current;
    const cacheVersion = mediaCacheVersion;
    const isLatest = () => seq === requestSeqRef.current && activeScopeKeyRef.current === scopeKey;
    return versoBridge
      .invoke("listFolderMedia", {
        ruleID,
        relativeSubfolderPath,
        recursive: true,
        fastOnly: true,
      })
      .then((fastList) => {
        const streaming = !isComplete(fastList);
        // An answer that started before the folder changed must not come back later.
        if (cacheVersion === mediaCacheVersion) {
          mediaScopeCache.set(scopeKey, { items: fastList, streaming });
        }
        if (!isLatest()) return;
        setItems(fastList);
        setStreamingMetadata(streaming);
      })
      .catch((err: unknown) => {
        if (isLatest()) onErrorRef.current(errorMessage(err));
      })
      .finally(() => {
        if (isLatest()) setLoading(false);
      });
  }, [activeScopeKeyRef, onErrorRef, relativeSubfolderPath, ruleID, scopeKey]);

  const reload = useCallback(
    async (forceRefresh = false) => {
      const cached = mediaScopeCache.get(scopeKey);
      if (cached && !forceRefresh) {
        setItems(cached.items);
        setStreamingMetadata(cached.streaming);
        setLoading(false);
        if (isComplete(cached.items)) return;
      }
      // The photos stay on the screen until the new list arrives, and the selection with them.
      await read();
    },
    [read, scopeKey],
  );

  // What the cache knows is already shown.
  useEffect(() => {
    const cached = mediaScopeCache.get(scopeKey);
    if (!cached || !isComplete(cached.items)) void read();
  }, [read, scopeKey]);

  useEffect(() => {
    const onInvalidate = (targetRuleID: string | null) => {
      if (targetRuleID === null || targetRuleID === ruleID) {
        void reload(true);
      }
    };
    invalidationListeners.add(onInvalidate);
    return () => {
      invalidationListeners.delete(onInvalidate);
    };
  }, [ruleID, reload]);

  // Listen to background progressive EXIF/XMP metadata chunks from Swift daemon
  useEffect(() => {
    return versoBridge.onMediaBatch((event) => {
      if (event.ruleID !== ruleID || event.items.length === 0) {
        if (event.ruleID === ruleID && event.isComplete) {
          const key = makeScopeKey(ruleID, relativeSubfolderPath);
          const current = mediaScopeCache.get(key);
          if (current) {
            mediaScopeCache.set(key, { ...current, streaming: false });
          }
          setStreamingMetadata(false);
        }
        return;
      }

      patchCachedMediaItems(event.items);
      const byPath = new Map(event.items.map((i) => [i.filePath, i]));

      setItems((prev) => {
        let changed = false;
        const next = prev.map((existing) => {
          const incoming = byPath.get(existing.filePath);
          if (!incoming) return existing;
          changed = true;
          return {
            ...incoming,
            relativeFolder: existing.relativeFolder ?? incoming.relativeFolder,
          };
        });
        if (changed && !next.some((i) => i.metadataLoaded === false)) {
          setStreamingMetadata(false);
        }
        return changed ? next : prev;
      });

      if (event.isComplete) {
        const key = makeScopeKey(ruleID, relativeSubfolderPath);
        const current = mediaScopeCache.get(key);
        if (current) {
          mediaScopeCache.set(key, { ...current, streaming: false });
        }
        setStreamingMetadata(false);
      }
    });
  }, [ruleID, relativeSubfolderPath]);

  useEffect(() => {
    const onPatched = (updatedItems: MediaMetadataDTO[]) => {
      const byPath = new Map(updatedItems.map((i) => [i.filePath, i]));
      setItems((prev) => {
        let changed = false;
        const next = prev.map((existing) => {
          const replacement = byPath.get(existing.filePath);
          if (!replacement) return existing;
          changed = true;
          return {
            ...replacement,
            relativeFolder: existing.relativeFolder ?? replacement.relativeFolder,
          };
        });
        return changed ? next : prev;
      });
    };
    patchListeners.add(onPatched);
    return () => {
      patchListeners.delete(onPatched);
    };
  }, []);

  return {
    items,
    loading,
    streamingMetadata,
    reload,
    applyUpdatedItemsInPlace: publishUpdatedMediaItems,
  };
}
