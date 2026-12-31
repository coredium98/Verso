import { versoBridge } from "../bridge/client";
import type { EventChoice } from "../components/SameEventDialog";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { ApplyMetadataBatchResultDTO } from "../types/domain";
import { mergeEditResults } from "../utils/photoEdits";
import { useAction } from "./useAction";
import type { RunCommand } from "./usePhotoFiles";
import type { SameEvent, SameEventsFound } from "./useSameEvents";

interface EventAnswersOptions {
  found: SameEventsFound;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onEdited: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** What the window of an event does. `onDone` closes it, once nothing can fail any more. */
export function useEventAnswers({
  found: { answer, hide, leaveWithoutPlace },
  t,
  runCommand,
  onEdited,
  onStatusNotice,
  onError,
}: EventAnswersOptions) {
  const { running, run } = useAction(onError);

  const refuse = ({ groupID, photos }: SameEvent, onDone: () => void) =>
    run(groupID, async () => {
      onDone();
      await answer(
        groupID,
        photos.map(({ filePath }) => filePath),
        false,
      );
    });

  const confirm = (event: SameEvent, choice: EventChoice, onDone: () => void) =>
    run(event.groupID, async () => {
      const { groupID, isConfirmed } = event;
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
        const next = await runCommand("createAlbum", { name: albumName, filePaths });
        if (!next || next.lastError) return;
        onStatusNotice(
          completed > 0
            ? fill(t.sameEventDoneNotice, { album: albumName, count: completed })
            : fill(t.albumAddedNotice, { album: albumName, count: filePaths.length }),
        );
      }
      onDone();
      leaveWithoutPlace(withoutPlace);
      if (isConfirmed) hide(groupID);
      else await answer(groupID, filePaths, true);
    });

  return { isBusy: running !== null, refuse, confirm };
}
