import { useState } from "react";
import { versoBridge } from "../bridge/client";
import { useAction } from "../hooks/useAction";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { useSameEvents, type SameEvent } from "../hooks/useSameEvents";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  ApplyMetadataBatchResultDTO,
  EventClueID,
  MediaMetadataDTO,
  UILanguage,
} from "../types/domain";
import { mergeEditResults } from "../utils/photoEdits";
import { eventName, sharedDetails } from "../utils/sharedDetails";
import { PhotoSamples, ReviewCard } from "./review/ReviewCard";
import { SameEventDialog, type EventChoice } from "./SameEventDialog";
import { SfIcon } from "./SfIcons";

const MAX_EVENTS = 6;
const MAX_SAMPLES = 4;
const MAX_FOLDERS = 3;

interface SameEventsProps {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  streamingMetadata: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onQuickLook: (filePath: string) => void;
  onEdited: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

function describeClues(clues: EventClueID[], t: TranslationCatalog): string {
  const names: Record<EventClueID, string> = {
    scene: t.eventClueScene,
    clothes: t.eventClueClothes,
    print: t.eventCluePrint,
    date: t.eventClueDate,
    neighbors: t.eventClueNeighbors,
  };
  const text = clues.map((clue) => names[clue]).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function nameFolders(folders: string[], t: TranslationCatalog): string {
  const names = folders.slice(0, MAX_FOLDERS).map((folder) => folder || t.sameEventsThisFolder);
  const others = folders.length - names.length;
  return names
    .concat(others > 0 ? fill(t.sameEventsOtherFolders, { count: others }) : [])
    .join(", ");
}

/** Photos that seem to come from the same event, to put together with one date and one place. */
export function SameEvents({
  ruleID,
  relativeSubfolderPath,
  items,
  streamingMetadata,
  language,
  t,
  runCommand,
  onQuickLook,
  onEdited,
  onStatusNotice,
  onError,
}: SameEventsProps) {
  const { events, unclearFolders, settle } = useSameEvents({
    ruleID,
    relativeSubfolderPath,
    items,
    streamingMetadata,
  });
  const [openID, setOpenID] = useState<string | null>(null);
  const { running, run } = useAction(onError);
  const isBusy = running !== null;
  const open = events.find(({ groupID }) => groupID === openID);
  if (events.length === 0 && unclearFolders.length === 0) return null;

  const refuse = ({ groupID, photos }: SameEvent) =>
    run(groupID, async () => {
      setOpenID(null);
      await settle(
        groupID,
        photos.map(({ filePath }) => filePath),
      );
    });

  const confirm = ({ groupID }: SameEvent, { filePaths, albumName, details }: EventChoice) =>
    run(groupID, async () => {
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
      setOpenID(null);
      await settle(groupID, filePaths);
    });

  return (
    <section
      className="grouped-tray overview-section ai-queue-section"
      data-testid="same-events-section"
    >
      <div className="ai-queue-heading-block">
        <h3 className="studio-card-title overview-heading-with-icon">
          <SfIcon name="photo.on.rectangle" size={16} />
          <span>{fill(t.sameEventsHeading, { count: events.length })}</span>
        </h3>
        {events.length > 0 && <span className="form-row-hint">{t.sameEventsSubtitle}</span>}
        {unclearFolders.length > 0 && (
          <span className="form-row-hint">
            {fill(t.sameEventsUnclear, { folders: nameFolders(unclearFolders, t) })}
          </span>
        )}
      </div>
      <div className="ai-queue-grid">
        {events.slice(0, MAX_EVENTS).map((event) => {
          const count = fill(t.photoCountLabel, { count: event.photos.length });
          return (
            <ReviewCard
              key={event.groupID}
              t={t}
              isBusy={isBusy}
              applyLabel={t.sameEventOpen}
              onApply={() => setOpenID(event.groupID)}
              onDismiss={() => void refuse(event)}
            >
              <PhotoSamples photos={event.photos.slice(0, MAX_SAMPLES)} onQuickLook={onQuickLook}>
                <strong>
                  {eventName(event.photos, sharedDetails(event.photos, language)) || count}
                </strong>
                <span className="form-row-hint">
                  {[count, describeClues(event.clues, t)].filter(Boolean).join(" · ")}
                </span>
              </PhotoSamples>
            </ReviewCard>
          );
        })}
      </div>
      {open && (
        <SameEventDialog
          key={open.groupID}
          event={open}
          reasons={describeClues(open.clues, t)}
          busy={isBusy}
          language={language}
          t={t}
          onConfirm={(choice) => void confirm(open, choice)}
          onRefuse={() => void refuse(open)}
          onClose={() => setOpenID(null)}
        />
      )}
    </section>
  );
}
