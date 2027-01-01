import { useState } from "react";
import { useAnswer } from "../hooks/useAnswer";
import { useEventAnswers } from "../hooks/useEventAnswers";
import type { RunCommand } from "../hooks/usePhotoFiles";
import type { SameEvent, SameEventsFound } from "../hooks/useSameEvents";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { ApplyMetadataBatchResultDTO } from "../types/domain";
import { describeClues } from "../utils/eventClues";
import { eventName } from "../utils/sharedDetails";
import { PhotoSamples, ReviewCard } from "./review/ReviewCard";
import { SameEventDialog } from "./SameEventDialog";

const MAX_EVENTS = 6;
const MAX_SAMPLES = 4;
const MAX_FOLDERS = 3;

interface SameEventsProps {
  found: SameEventsFound;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onQuickLook: (filePath: string) => void;
  onEdited: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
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
  found,
  t,
  runCommand,
  onQuickLook,
  onEdited,
  onStatusNotice,
  onError,
}: SameEventsProps) {
  const { events, leaveWithoutPlace } = found;
  const [openID, setOpenID] = useState<string | null>(null);
  const { isBusy, refuse, confirm } = useEventAnswers({
    found,
    t,
    runCommand,
    onEdited,
    onStatusNotice,
    onError,
  });
  const shown = events.slice(0, MAX_EVENTS);
  const { answer: details } = useAnswer(
    "findSharedDetails",
    { groups: shown.map(({ photos }) => photos.map(({ filePath }) => filePath)) },
    { change: events },
  );
  const open = events.find(({ groupID }) => groupID === openID);
  const close = () => setOpenID(null);

  const card = (event: SameEvent, index: number) => {
    const { groupID, photos, clues, isConfirmed, place } = event;
    const count = fill(t.photoCountLabel, { count: photos.length });
    const missing = place?.missing ?? [];
    return (
      <ReviewCard
        key={groupID}
        t={t}
        isBusy={isBusy}
        applyLabel={isConfirmed ? t.sameEventCompleteOpen : t.sameEventOpen}
        onApply={() => setOpenID(groupID)}
        onDismiss={() => (isConfirmed ? leaveWithoutPlace(missing) : void refuse(event, close))}
      >
        <PhotoSamples photos={photos.slice(0, MAX_SAMPLES)} onQuickLook={onQuickLook}>
          <strong>{eventName(photos, details?.[index]?.date, place) || count}</strong>
          <span className="form-row-hint">
            {isConfirmed
              ? fill(t.sameEventConfirmed, { count: missing.length })
              : [count, describeClues(clues, t)].filter(Boolean).join(" · ")}
          </span>
        </PhotoSamples>
      </ReviewCard>
    );
  };

  return (
    <div className="ai-queue-section" data-testid="same-events-section">
      <span className="form-row-hint">{t.sameEventsSubtitle}</span>
      <div className="ai-queue-grid">{shown.map(card)}</div>
      {open && (
        <SameEventDialog
          key={open.groupID}
          event={open}
          reasons={describeClues(open.clues, t)}
          busy={isBusy}
          t={t}
          onConfirm={(choice) => void confirm(open, choice, close)}
          onRefuse={() => void refuse(open, close)}
          onClose={close}
        />
      )}
    </div>
  );
}

/** Why Verso proposes no event in some folders. */
export function UnclearFolders({ folders, t }: { folders: string[]; t: TranslationCatalog }) {
  if (folders.length === 0) return null;
  return (
    <span className="form-row-hint">
      {fill(t.sameEventsUnclear, { folders: nameFolders(folders, t) })}
    </span>
  );
}
