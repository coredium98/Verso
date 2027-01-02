import { useCallback, useEffect, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { AppSnapshot, MediaMetadataBatchEventDTO, MediaMetadataDTO } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { noteMoves } from "../utils/fileMoves";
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
  noteMoves(snapshot.recentActivity);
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

/**
 * Puts what was read in the place of what was known. The details of a folder are read in the
 * background: an edit can be faster, so they only complete the photos that still wait for them.
 */
function withDetails(
  items: MediaMetadataDTO[],
  read: MediaMetadataDTO[],
  source: "edit" | "background",
): MediaMetadataDTO[] {
  const byPath = new Map(read.map((item) => [item.filePath, item]));
  let changed = false;
  const next = items.map((known) => {
    const found = byPath.get(known.filePath);
    if (!found || (source === "background" && known.metadataLoaded !== false)) return known;
    changed = true;
    return { ...found, relativeFolder: known.relativeFolder ?? found.relativeFolder };
  });
  return changed ? next : items;
}

function patchCachedMediaItems(read: MediaMetadataDTO[], source: "edit" | "background"): void {
  for (const [key, entry] of mediaScopeCache.entries()) {
    const items = withDetails(entry.items, read, source);
    if (items === entry.items) continue;
    mediaScopeCache.set(key, { items, streaming: entry.streaming && !isComplete(items) });
  }
}

/** Shows edited photos in every mounted view, without reading the folder again. */
export function publishUpdatedMediaItems(updatedItems: MediaMetadataDTO[]): void {
  patchCachedMediaItems(updatedItems, "edit");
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
  /** The details that arrived while the list of the folder was still on its way. */
  const earlyDetailsRef = useRef<MediaMetadataBatchEventDTO[] | null>(null);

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
    const early: MediaMetadataBatchEventDTO[] = [];
    earlyDetailsRef.current = early;
    return versoBridge
      .invoke("listFolderMedia", {
        ruleID,
        relativeSubfolderPath,
        recursive: true,
        fastOnly: true,
      })
      .then((list) => {
        if (earlyDetailsRef.current === early) earlyDetailsRef.current = null;
        const items = withDetails(
          list,
          early.flatMap((event) => event.items),
          "background",
        );
        const streaming = !isComplete(items) && !early.some((event) => event.isComplete);
        // An answer that started before the folder changed must not come back later.
        if (cacheVersion === mediaCacheVersion) {
          mediaScopeCache.set(scopeKey, { items, streaming });
        }
        if (!isLatest()) return;
        setItems(items);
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

  // The details of the photos that were not known yet, group by group.
  useEffect(() => {
    return versoBridge.onMediaBatch((event) => {
      if (event.ruleID !== ruleID) return;
      earlyDetailsRef.current?.push(event);
      patchCachedMediaItems(event.items, "background");
      setItems((prev) => withDetails(prev, event.items, "background"));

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
      setItems((prev) => withDetails(prev, updatedItems, "edit"));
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
