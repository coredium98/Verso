import { useState } from "react";
import { useEventAnswers, type EventAnswersOptions } from "../hooks/useEventAnswers";
import { fill } from "../i18n/fill";
import { describeClues } from "../utils/eventClues";
import type { NamedEvent } from "../utils/folderTodo";
import { PhotoSamples, ReviewCard } from "./review/ReviewCard";
import { SameEventDialog } from "./SameEventDialog";

const MAX_EVENTS = 6;
const MAX_SAMPLES = 4;

interface SameEventsProps extends EventAnswersOptions {
  events: NamedEvent[];
  onQuickLook: (filePath: string) => void;
}

/** Photos that seem to come from the same event, to put together with one date and one place. */
export function SameEvents({ events, onQuickLook, ...actions }: SameEventsProps) {
  const { t } = actions;
  /** The list can change while the person answers: the window keeps its own event. */
  const [open, setOpen] = useState<NamedEvent | null>(null);
  const { isBusy, refuse, confirm, leaveWithoutPlace } = useEventAnswers(actions);
  const close = () => setOpen(null);

  const card = (event: NamedEvent) => {
    const { groupID, name, photos, clues, isConfirmed, place } = event;
    const count = fill(t.photoCountLabel, { count: photos.length });
    return (
      <ReviewCard
        key={groupID}
        t={t}
        isBusy={isBusy}
        applyLabel={isConfirmed ? t.sameEventCompleteOpen : t.sameEventOpen}
        onApply={() => setOpen(event)}
        onDismiss={() => void (isConfirmed ? leaveWithoutPlace(event) : refuse(event, close))}
      >
        <PhotoSamples photos={photos.slice(0, MAX_SAMPLES)} onQuickLook={onQuickLook}>
          <strong>{name || count}</strong>
          <span className="form-row-hint">
            {isConfirmed
              ? fill(t.sameEventConfirmed, { count: place?.missing.length ?? 0 })
              : [count, describeClues(clues, t)].filter(Boolean).join(" · ")}
          </span>
        </PhotoSamples>
      </ReviewCard>
    );
  };

  return (
    <div className="ai-queue-section" data-testid="same-events-section">
      <span className="form-row-hint">{t.sameEventsSubtitle}</span>
      <div className="ai-queue-grid">{events.slice(0, MAX_EVENTS).map(card)}</div>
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
