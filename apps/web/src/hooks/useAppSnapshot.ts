import { useCallback, useEffect, useState } from "react";
import { versoBridge, type BridgeCommandMap, type SnapshotCommand } from "../bridge/client";
import type { AppSnapshot } from "../types/domain";
import { followFiles } from "./useFolderMediaStore";
import { followPhotos } from "../utils/draftStorage";
import { errorMessage } from "../utils/errors";
import { readLayout, saveLayout } from "../utils/layoutStorage";
import { forgetOldPreferences, readOldPreferences } from "../utils/preferences";

export interface StatusNotice {
  message: string;
  canUndo?: boolean;
  /** What a click on its button does. */
  action?: { label: string; run: () => void };
  /** An action that came later is not the one that the message offers to undo. */
  shownAt: number;
}

export type NewNotice = Omit<StatusNotice, "shownAt">;

/** Someone who reads slowly still has time to click. */
const NOTICE_MS = { plain: 8_000, withButton: 20_000 };

/** The state of the app, the open folder, and the messages about what just happened. */
export function useAppSnapshot() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [selectedRuleID, setSelectedRuleID] = useState(() => readLayout("selectedRuleID"));
  const [selectedSubfolderPath, setSelectedSubfolderPath] = useState<string | null>(null);
  const [selectedAlbumID, setSelectedAlbumID] = useState<string | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [notice, showNotice] = useState<StatusNotice | null>(null);

  const setNotice = useCallback(
    (next: NewNotice | null) => showNotice(next && { ...next, shownAt: Date.now() }),
    [],
  );
  useEffect(() => {
    if (!notice) return;
    const delay = notice.canUndo || notice.action ? NOTICE_MS.withButton : NOTICE_MS.plain;
    const end = window.setTimeout(() => showNotice(null), delay);
    return () => window.clearTimeout(end);
  }, [notice]);

  const selectRule = useCallback((id: string | null) => {
    setSelectedRuleID(id);
    setSelectedSubfolderPath(null);
    setSelectedAlbumID(null);
    saveLayout("selectedRuleID", id);
  }, []);

  const applySnapshot = useCallback((next: AppSnapshot) => {
    // For screen readers, and for the numbers in the texts.
    document.documentElement.lang = next.uiLanguage;
    setSnapshot(next);
    followPhotos();
    followFiles(next);
    setSelectedRuleID((current) => {
      if (current && next.rules.some((rule) => rule.id === current)) return current;
      const first = next.rules[0]?.id ?? null;
      saveLayout("selectedRuleID", first);
      return first;
    });
  }, []);

  const reportError = useCallback((error: unknown) => setClientError(errorMessage(error)), []);

  useEffect(() => {
    const load = async () => {
      const current = await versoBridge.invoke("getSnapshot");
      const old = readOldPreferences();
      applySnapshot(old ? await versoBridge.invoke("setPreferences", old) : current);
      forgetOldPreferences();
    };
    void load().catch(reportError);
    return versoBridge.subscribe(applySnapshot);
  }, [applySnapshot, reportError]);

  /** Runs a command that answers with the new state. Shows the error and returns `null` when it fails. */
  const runCommand = useCallback(
    async <K extends SnapshotCommand>(
      command: K,
      payload?: BridgeCommandMap[K]["payload"],
    ): Promise<AppSnapshot | null> => {
      try {
        const next = (await versoBridge.invoke(command, payload)) as AppSnapshot;
        applySnapshot(next);
        return next;
      } catch (error: unknown) {
        reportError(error);
        return null;
      }
    },
    [applySnapshot, reportError],
  );

  const dismissError = async () => {
    setClientError(null);
    if (snapshot?.lastError) await runCommand("dismissError");
  };

  return {
    snapshot,
    applySnapshot,
    runCommand,
    selectedRule:
      snapshot?.rules.find((r) => r.id === selectedRuleID) ?? snapshot?.rules[0] ?? null,
    selectRule,
    selectedAlbum: snapshot?.albums.find((album) => album.id === selectedAlbumID) ?? null,
    /** `null` goes back to the open folder. */
    selectAlbum: setSelectedAlbumID,
    selectedSubfolderPath,
    setSelectedSubfolderPath,
    error: clientError ?? snapshot?.lastError ?? null,
    reportError,
    dismissError,
    notice,
    setNotice,
  };
}
