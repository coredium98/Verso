import type { BridgeCommandMap, SnapshotCommand } from "../bridge/client";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  AppSnapshot,
  CopiesToMergeDTO,
  PhotoSourceDTO,
  RenameRecordDTO,
} from "../types/domain";

/** Runs a command and shows its new state. Gives `null` when it failed. */
export type RunCommand = <K extends SnapshotCommand>(
  command: K,
  payload?: BridgeCommandMap[K]["payload"],
) => Promise<AppSnapshot | null>;

interface PhotoFilesOptions {
  rule: PhotoSourceDTO;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onStatusNotice: (message: string, canUndo?: boolean) => void;
}

/** False when the action left no record, for example if the trash did not say where a photo is.
 * An undo would then revert an older action. */
function isLatestAction(
  { recentActivity }: AppSnapshot,
  filePaths: string[],
  kind: RenameRecordDTO["kind"],
): boolean {
  const latest = recentActivity[0];
  return (
    latest?.kind === kind &&
    filePaths.some((path) => path.endsWith(latest?.originalFilename ?? "/"))
  );
}

/** Renames photos, moves them, or puts them in the trash. Ctrl+Z reverts each action. */
export function usePhotoFiles({ rule, t, runCommand, onStatusNotice }: PhotoFilesOptions) {
  const run = async <K extends SnapshotCommand>(
    command: K,
    payload: BridgeCommandMap[K]["payload"],
    notice: string,
    filePaths: string[],
    kind?: RenameRecordDTO["kind"],
  ): Promise<AppSnapshot | null> => {
    const next = await runCommand(command, payload);
    // The window already shows what went wrong.
    if (!next || next.lastError) return null;
    onStatusNotice(notice, isLatestAction(next, filePaths, kind));
    return next;
  };

  const move = async (filePaths: string[], relativePath: string) => {
    const next = await runCommand("movePhotos", { ruleID: rule.id, filePaths, relativePath });
    if (!next || next.lastError) return null;
    // Windows can write a path in both ways.
    const plain = (path: string) => path.replaceAll("\\", "/");
    const root = next.rules.find(({ id }) => id === rule.id)?.folderPath ?? "";
    const target = [plain(root), relativePath].filter(Boolean).join("/");
    // The photos that were already there did not move: an undo would revert an older action.
    const moved = filePaths.filter((path) => plain(path).replace(/\/[^/]*$/, "") !== target);
    if (moved.length === 0) onStatusNotice(t.alreadyInFolderNotice);
    else {
      const notice = fill(t.movedPhotosNotice, { count: moved.length, folder: relativePath });
      onStatusNotice(notice, isLatestAction(next, moved, "move"));
    }
    return next;
  };

  return {
    trash: (filePaths: string[]) =>
      run(
        "trashPhotos",
        { filePaths },
        fill(t.trashedPhotosNotice, { count: filePaths.length }),
        filePaths,
        "trash",
      ),
    /** One photo of each group stays, with what the others said. One undo brings everything back. */
    merge: (groups: CopiesToMergeDTO[]) => {
      const leaving = groups.flatMap(({ leave }) => leave);
      const notice = fill(t.mergedPhotosNotice, { count: leaving.length });
      return run("mergeDuplicates", { groups }, notice, leaving, "trash");
    },
    /** Only the voice: the photo stays. */
    removeVoice: (filePath: string, voicePath: string) =>
      run("removePhotoVoice", { filePath }, t.voiceRemovedNotice, [voicePath], "trash"),
    rename: (filePath: string, name: string) =>
      run("renamePhoto", { filePath, name }, t.renamedPhotoNotice, [filePath]),
    move,
    /** The name of the new folder can be cleaned on its way, so it is read from the answer. */
    moveToNewFolder: async (filePaths: string[], folderName: string) => {
      const known = new Set((rule.discoveredSubfolders ?? []).map((folder) => folder.relativePath));
      const next = await runCommand("createSubfolder", { ruleID: rule.id, folderName });
      const created = next?.rules
        .find(({ id }) => id === rule.id)
        ?.discoveredSubfolders.find((folder) => !known.has(folder.relativePath));
      return created ? move(filePaths, created.relativePath) : null;
    },
  };
}
