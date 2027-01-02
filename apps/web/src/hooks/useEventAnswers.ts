import { versoBridge } from "../bridge/client";
import type { EventChoice } from "../components/SameEventDialog";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { ApplyMetadataBatchResultDTO } from "../types/domain";
import { pathsOf, type SameEvent } from "../utils/folderTodo";
import { mergeEditResults } from "../utils/photoEdits";
import { useAction } from "./useAction";
import type { RunCommand } from "./usePhotoFiles";

export interface EventAnswersOptions {
  t: TranslationCatalog;
  runCommand: RunCommand;
  onEdited: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
  /** Hides suggestions. `completesLast`: one undo takes back the action before too. */
  dismiss: (keys: string[], completesLast?: boolean) => Promise<void>;
  /** Reads what is left to propose. */
  refresh: () => Promise<void>;
}

/** Two rules can give a place to a photo. Refusing one refuses both. */
const placeDismissKey = (filePath: string) => `pred_place:${filePath}`;

/** What the window of an event does. `onDone` closes it, once nothing can fail any more. */
export function useEventAnswers({
  t,
  runCommand,
  onEdited,
  onStatusNotice,
  onError,
  dismiss,
  refresh,
}: EventAnswersOptions) {
  const { running, run } = useAction(onError);

  /** Keeps what the person said of these photos. They are not proposed as a group again. */
  const answer = async (filePaths: string[], isSameEvent: boolean, completesLast: boolean) => {
    await versoBridge.invoke("answerEvent", { filePaths, isSameEvent, completesLast });
    await refresh();
  };

  /** These photos stay without a place, unless the person gives them one. */
  const leaveWithoutPlace = (filePaths: string[], completesLast = false) =>
    dismiss(filePaths.map(placeDismissKey), completesLast);

  const refuse = ({ groupID, photos }: SameEvent, onDone: () => void) =>
    run(groupID, async () => {
      onDone();
      await answer(pathsOf(photos), false, false);
    });

  const confirm = (event: SameEvent, choice: EventChoice, onDone: () => void) =>
    run(event.groupID, async () => {
      const { filePaths, albumName, details, withoutPlace } = choice;
      // One click is one action: a single undo reverts all of it.
      const undoGroupID = crypto.randomUUID();
      const results: ApplyMetadataBatchResultDTO[] = [];
      for (const { filePaths: missing, patch } of details) {
        const edit = { filePaths: missing, patch, undoGroupID };
        results.push(await versoBridge.invoke("applyMetadataBatch", edit));
      }
      const completed = new Set(details.flatMap((detail) => detail.filePaths)).size;
      if (results.length > 0) {
        const edited = mergeEditResults(results);
        onEdited(edited, fill(t.sameEventEditedNotice, { count: completed }));
        // The reason is already shown, and the choices stay on screen.
        if (edited.updatedCount === 0) return;
      }
      // The album comes last: trying again after a failure never creates it twice.
      if (albumName !== null) {
        const next = await runCommand("createAlbum", {
          name: albumName,
          filePaths,
          completesLast: results.length > 0,
        });
        if (!next || next.lastError) return;
        onStatusNotice(
          completed > 0
            ? fill(t.sameEventDoneNotice, { album: albumName, count: completed })
            : fill(t.albumAddedNotice, { album: albumName, count: filePaths.length }),
        );
      }
      onDone();
      // One undo takes back everything that this window did.
      const isEdited = results.length > 0 || albumName !== null;
      await leaveWithoutPlace(withoutPlace, isEdited);
      if (event.isConfirmed) await refresh();
      else await answer(filePaths, true, isEdited || withoutPlace.length > 0);
    });

  return {
    isBusy: running !== null,
    refuse,
    confirm,
    leaveWithoutPlace: (event: SameEvent) =>
      run(event.groupID, () => leaveWithoutPlace(event.place?.missing ?? [])),
  };
}
