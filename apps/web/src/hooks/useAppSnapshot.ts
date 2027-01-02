import { useCallback, useEffect, useRef, useState } from "react";
import { versoBridge, type BridgeCommandMap, type SnapshotCommand } from "../bridge/client";
import type { AppSnapshot, FolderRuleDTO, FolderTreeNodeDTO, Lives } from "../types/domain";
import { followFiles } from "./useFolderMediaStore";
import { useChange } from "./useScopedState";
import { followPhotos } from "../utils/draftStorage";
import { errorMessage } from "../utils/errors";
import { followPaths } from "../utils/fileMoves";
import { readLayout, saveLayout } from "../utils/layoutStorage";
import { joinDisplayPath } from "../utils/paths";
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

function hasSameLives(known: Lives | null, next: Lives): boolean {
  const years = ({ birthYears, deathYears }: Lives) => JSON.stringify([birthYears, deathYears]);
  return known !== null && years(known) === years(next);
}

/** Every folder that the sidebar shows inside this one. */
function foldersOf({ folderTree }: FolderRuleDTO): string[] {
  const pathsIn = (nodes: FolderTreeNodeDTO[]): string[] =>
    nodes.flatMap(({ relativePath, children }) => [relativePath, ...pathsIn(children)]);
  return pathsIn(folderTree);
}

/** The state of the app, the open folder, and the messages about what just happened. */
export function useAppSnapshot() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  /** When people were born and died. Another object asks for the suggestions again. */
  const [lives, setLives] = useState<Lives | null>(null);
  const latestRef = useRef<AppSnapshot | null>(null);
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

  const show = useCallback((next: AppSnapshot) => {
    latestRef.current = next;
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

  /** Shows what an action answered. It can matter to the suggestions without being in the state. */
  const applySnapshot = useCallback(
    (next: AppSnapshot) => {
      setLives(next);
      show(next);
    },
    [show],
  );

  const selectedRule =
    snapshot?.rules.find((r) => r.id === selectedRuleID) ?? snapshot?.rules[0] ?? null;
  // The open folder can get another name, or its old one back.
  useChange(snapshot, () => {
    if (!selectedRule || selectedSubfolderPath === null) return;
    const open = joinDisplayPath(selectedRule.folderPath, selectedSubfolderPath);
    const byPath = new Map(
      foldersOf(selectedRule).map((path) => [joinDisplayPath(selectedRule.folderPath, path), path]),
    );
    const [found] = followPaths([open], Array.from(byPath.keys()));
    const path = found && byPath.get(found);
    if (path) setSelectedSubfolderPath(path);
  });

  const reportError = useCallback((error: unknown) => setClientError(errorMessage(error)), []);

  useEffect(() => {
    const load = async () => {
      const current = await versoBridge.invoke("getSnapshot");
      const old = readOldPreferences();
      applySnapshot(old ? await versoBridge.invoke("setPreferences", old) : current);
      forgetOldPreferences();
    };
    void load().catch(reportError);
    return versoBridge.subscribe((next) => {
      const known = latestRef.current;
      // The app speaks after each look at the disk, which often changed nothing here.
      if (JSON.stringify(next) === JSON.stringify(known)) return;
      setLives((current) => (hasSameLives(current, next) ? current : next));
      show(next);
      // A folder that was dropped on the window opens, like one chosen with the button.
      const added =
        known && next.rules.find(({ id }) => !known.rules.some((rule) => rule.id === id));
      if (added) selectRule(added.id);
    });
  }, [applySnapshot, reportError, selectRule, show]);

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
    lives,
    applySnapshot,
    runCommand,
    selectedRule,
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
