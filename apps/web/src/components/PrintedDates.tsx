import { useState } from "react";
import { versoBridge } from "../bridge/client";
import { useAction } from "../hooks/useAction";
import type { RunCommand } from "../hooks/usePhotoFiles";
import type { PrintedDatesFolder } from "../hooks/usePrintedDates";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  ApplyMetadataBatchResultDTO,
  DayOrder,
  PrintedDatesTrust,
  UILanguage,
} from "../types/domain";
import { formatExistingExifDate, parseNaturalDate } from "../utils/dateParser";
import { mergeEditResults } from "../utils/photoEdits";
import { PrintedDatesDialog, type DatedPhotos } from "./PrintedDatesDialog";
import { PhotoSamples, ReviewCard } from "./review/ReviewCard";

const MAX_FOLDERS = 6;
const MAX_SAMPLES = 4;

interface PrintedDatesProps {
  /** Those that wait for an answer. */
  folders: PrintedDatesFolder[];
  language: UILanguage;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onQuickLook: (filePath: string) => void;
  onEdited: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  /** An answer changes which dates are shown, everywhere. */
  onAnswered: () => Promise<void>;
  onDismiss: (keys: string[]) => void;
  onError: (message: string) => void;
}

/** `false` once the person refused the dates of this folder, or wants to see them one by one. */
export function isWaiting({ trust }: PrintedDatesFolder): boolean {
  return trust !== "no" && trust !== "oneByOne";
}

/** The order that the person already gave for this folder. A new answer keeps it. */
function knownOrder(asksOrder: boolean, order: PrintedDatesFolder["order"]): DayOrder | null {
  return asksOrder && order !== "unknown" && order !== "mixed" ? order : null;
}

function folderName({ relativeFolder }: PrintedDatesFolder, t: TranslationCatalog): string {
  return relativeFolder || t.printedDatesThisFolder;
}

/** One question for the printed dates of each folder: can they be trusted? */
export function PrintedDates({
  folders,
  language,
  t,
  runCommand,
  onQuickLook,
  onEdited,
  onAnswered,
  onDismiss,
  onError,
}: PrintedDatesProps) {
  const [openPath, setOpenPath] = useState<string | null>(null);
  const { running, run } = useAction(onError);
  const isBusy = running !== null;

  const open = folders.find(({ folderPath }) => folderPath === openPath);

  const save = async (
    { folderPath, asksOrder, order: known }: PrintedDatesFolder,
    trust: PrintedDatesTrust | null,
    order: DayOrder | null = knownOrder(asksOrder, known),
  ) => {
    const next = await runCommand("setPrintedDatesChoice", { folderPath, trust, order });
    if (next) await onAnswered();
  };
  const answer = (folder: PrintedDatesFolder, trust: PrintedDatesTrust | null, order?: DayOrder) =>
    void run(folder.folderPath, () => save(folder, trust, order));

  const confirm = (folder: PrintedDatesFolder, choice: DatedPhotos[]) =>
    void run(folder.folderPath, async () => {
      // One click is one action: a single undo reverts all of it.
      const undoGroupID = crypto.randomUUID();
      const results: ApplyMetadataBatchResultDTO[] = [];
      for (const { dateISO, filePaths } of choice) {
        const parsed = parseNaturalDate(dateISO, language);
        if (!parsed) continue;
        const { exifDateString, iptcDateString } = parsed;
        const patch = { exifDateString, iptcDateString };
        results.push(
          await versoBridge.invoke("applyMetadataBatch", { filePaths, patch, undoGroupID }),
        );
      }
      const edited = mergeEditResults(results);
      onEdited(edited, fill(t.printedDatesDoneNotice, { count: edited.updatedCount }));
      // The reason is already shown, and the choices stay on screen.
      if (edited.updatedCount === 0) return;
      setOpenPath(null);
      if (folder.trust !== "yes") await save(folder, "yes");
    });

  return (
    <div className="ai-queue-section" data-testid="printed-dates-section">
      <span className="form-row-hint">{t.printedDatesSubtitle}</span>
      <div className="ai-queue-grid">
        {folders.slice(0, MAX_FOLDERS).map((folder) => {
          const { days, trust } = folder;
          const doubtful = days.filter(({ doubts }) => doubts.length > 0);
          const [example] = days.filter(({ doubts }) => doubts.length === 0).concat(days);
          const photos = [example, ...days.filter((day) => day !== example)].flatMap(
            (day) => day.photos,
          );
          const isTrusted = trust === "yes";
          return (
            <ReviewCard
              key={folder.folderPath}
              t={t}
              isBusy={isBusy}
              applyLabel={isTrusted ? t.printedDatesOpen : t.printedDatesYes}
              onApply={() => setOpenPath(folder.folderPath)}
              dismissLabel={isTrusted ? undefined : t.printedDatesNo}
              onDismiss={() =>
                isTrusted
                  ? onDismiss(photos.map(({ filePath }) => `ocr_date:${filePath}`))
                  : answer(folder, "no")
              }
              otherAction={
                isTrusted
                  ? undefined
                  : { label: t.printedDatesOneByOne, run: () => answer(folder, "oneByOne") }
              }
            >
              <PhotoSamples photos={photos.slice(0, MAX_SAMPLES)} onQuickLook={onQuickLook}>
                <strong>{folderName(folder, t)}</strong>
                <span className="form-row-hint">
                  {fill(t.photoCountLabel, { count: photos.length })} · « {example.printed[0]} » →{" "}
                  {example.datesISO
                    .map((date) => formatExistingExifDate(date, language) ?? date)
                    .join(t.printedDateOr)}
                </span>
                {doubtful.length > 0 && (
                  <span className="form-row-hint">
                    {fill(t.printedDatesDoubtful, { count: doubtful.length })}
                  </span>
                )}
              </PhotoSamples>
            </ReviewCard>
          );
        })}
      </div>
      {open && (
        <PrintedDatesDialog
          key={`${open.folderPath}::${open.order}`}
          folder={open}
          folderName={folderName(open, t)}
          busy={isBusy}
          language={language}
          t={t}
          onOrder={(order) => answer(open, open.trust ?? null, order)}
          onConfirm={(choice) => confirm(open, choice)}
          onClose={() => setOpenPath(null)}
        />
      )}
    </div>
  );
}

interface PrintedDatesAnsweredProps {
  folders: PrintedDatesFolder[];
  t: TranslationCatalog;
  runCommand: RunCommand;
  onAnswered: () => Promise<void>;
  onError: (message: string) => void;
}

/** The folders whose printed dates are hidden or shown one by one. The person can change their mind. */
export function PrintedDatesAnswered({
  folders,
  t,
  runCommand,
  onAnswered,
  onError,
}: PrintedDatesAnsweredProps) {
  const { running, run } = useAction(onError);
  const askAgain = ({ folderPath, asksOrder, order }: PrintedDatesFolder) =>
    run(folderPath, async () => {
      const answer = { folderPath, trust: null, order: knownOrder(asksOrder, order) };
      if (await runCommand("setPrintedDatesChoice", answer)) await onAnswered();
    });
  return folders.map((folder) => (
    <div key={folder.folderPath} className="printed-answer">
      <span className="form-row-hint">
        {fill(folder.trust === "no" ? t.printedDatesHidden : t.printedDatesAlone, {
          folder: folderName(folder, t),
          count: folder.photoCount,
        })}
      </span>
      <button
        type="button"
        className="btn btn-quiet studio-compact-btn"
        disabled={running !== null}
        onClick={() => void askAgain(folder)}
      >
        {t.printedDatesChange}
      </button>
    </div>
  ));
}
