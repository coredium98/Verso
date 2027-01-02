import { useCallback, useState } from "react";
import { versoBridge } from "../bridge/client";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n";
import type {
  AppSnapshot,
  CapitalizationPreviewDTO,
  NumberExistingPreviewDTO,
  WhitespaceCleanupPreviewDTO,
  WhitespaceIssueKind,
} from "../types/domain";
import { latestBatch } from "../utils/activity";
import type { StatusNotice } from "./useAppSnapshot";

interface CleanupPreviews {
  trimSpaces: WhitespaceCleanupPreviewDTO;
  capitalizeFolders: CapitalizationPreviewDTO;
  numberExisting: NumberExistingPreviewDTO;
}
export type CleanupKind = keyof CleanupPreviews;

/** A cleanup that waits for the answer of the person. */
export type PendingCleanup = {
  [K in CleanupKind]: {
    kind: K;
    ruleID: string;
    relativeSubfolderPath: string | null;
    preview: CleanupPreviews[K];
  };
}[CleanupKind];

/** What a cleanup would change, or `null` when there is nothing to do. */
async function previewCleanup(
  kind: CleanupKind,
  ruleID: string,
  relativeSubfolderPath: string | null,
): Promise<PendingCleanup | null> {
  const target = { ruleID, relativeSubfolderPath };
  switch (kind) {
    case "trimSpaces": {
      const scope = { ruleID, relativeSubfolderPath };
      const preview = await versoBridge.invoke("previewWhitespaceCleanup", scope);
      return preview.totalFiles > 0 ? { kind, preview, ...target } : null;
    }
    case "capitalizeFolders": {
      const preview = await versoBridge.invoke("previewCapitalizeFolders", { ruleID });
      return preview.totalFolders + preview.totalFiles > 0 ? { kind, preview, ...target } : null;
    }
    case "numberExisting": {
      const scope = { ruleID, relativeSubfolderPath };
      const preview = await versoBridge.invoke("previewNumberExisting", scope);
      return preview.totalFiles > 0 ? { kind, preview, ...target } : null;
    }
  }
}

interface FolderCleanupOptions {
  t: TranslationCatalog;
  snapshot: AppSnapshot | null;
  applySnapshot: (next: AppSnapshot) => void;
  onNotice: (notice: StatusNotice) => void;
  onError: (error: unknown) => void;
}

/** Cleans the names of files and folders, each time after showing what would change. */
export function useFolderCleanups({
  t,
  snapshot,
  applySnapshot,
  onNotice,
  onError,
}: FolderCleanupOptions) {
  const [pending, setPending] = useState<PendingCleanup | null>(null);

  const request = useCallback(
    async (kind: CleanupKind, ruleID: string, relativeSubfolderPath: string | null = null) => {
      try {
        const cleanup = await previewCleanup(kind, ruleID, relativeSubfolderPath);
        if (cleanup) return setPending(cleanup);
        const nothingToDo: Record<CleanupKind, string> = {
          trimSpaces: t.trimSpacesNoneFound,
          capitalizeFolders: t.capitalizeFoldersNoneFound,
          numberExisting: t.numberExistingNoneFound,
        };
        onNotice({ message: nothingToDo[kind] });
      } catch (error: unknown) {
        onError(error);
      }
    },
    [onError, onNotice, t],
  );

  const execute = async (run: () => Promise<AppSnapshot>, doneNotice: string) => {
    const latestBefore = snapshot?.recentActivity[0]?.id;
    setPending(null);
    try {
      const next = await run();
      applySnapshot(next);
      const batch = latestBatch(next.recentActivity);
      if (batch.length > 0 && batch[0].id !== latestBefore) {
        const message = fill(doneNotice, { count: batch.length });
        onNotice({ message, canUndo: true });
      }
    } catch (error: unknown) {
      onError(error);
    }
  };

  const target = pending && {
    ruleID: pending.ruleID,
    relativeSubfolderPath: pending.relativeSubfolderPath,
  };
  return {
    pending,
    request,
    cancel: () => setPending(null),
    trimSpaces: async (kinds: WhitespaceIssueKind[]) => {
      if (!target || kinds.length === 0) return;
      const run = () => versoBridge.invoke("executeWhitespaceCleanup", { ...target, kinds });
      await execute(run, t.trimSpacesDoneNotice);
    },
    capitalizeFolders: async (syncFilenames: boolean) => {
      if (!target) return;
      const { ruleID } = target;
      const run = () => versoBridge.invoke("executeCapitalizeFolders", { ruleID, syncFilenames });
      await execute(run, t.capitalizeFoldersDoneNotice);
    },
    numberExisting: async () => {
      if (!target) return;
      const run = () => versoBridge.invoke("executeNumberExisting", target);
      await execute(run, t.numberExistingDoneNotice);
    },
  };
}

export type FolderCleanups = ReturnType<typeof useFolderCleanups>;
