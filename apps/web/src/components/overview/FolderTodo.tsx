import type { ReactNode } from "react";
import type { BirthYearsFound } from "../../hooks/useBirthYears";
import type { FolderFindingsOptions } from "../../hooks/useFolderFindings";
import type { PeopleAnalysis } from "../../hooks/usePeopleAnalysis";
import type { RunCommand } from "../../hooks/usePhotoFiles";
import type { usePrintedDates } from "../../hooks/usePrintedDates";
import { useReviewSuggestions } from "../../hooks/useReviewSuggestions";
import type { SameEventsFound } from "../../hooks/useSameEvents";
import type { ScanFindings } from "../../hooks/useScanInsights";
import type { TodoProgress } from "../../hooks/useTodoProgress";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type {
  ApplyMetadataBatchResultDTO,
  Lives,
  MediaMetadataDTO,
  UILanguage,
} from "../../types/domain";
import type { FolderStats } from "../../utils/folderStats";
import { photoPeople } from "../../utils/photoFields";
import { buildThumbUrl, faceThumbUrl } from "../../utils/thumbUrl";
import { firstRows, orderRows, type TodoRowID } from "../../utils/todoRows";
import { BirthYears } from "../BirthYears";
import { FaceGroups } from "../people/FaceGroups";
import { KeyPhotos } from "../KeyPhotos";
import { isWaiting, PrintedDates, PrintedDatesAnswered } from "../PrintedDates";
import { Retouches } from "../review/Retouches";
import { Suggestions } from "../review/Suggestions";
import { SameEvents, UnclearFolders } from "../SameEvents";
import { TodoRow, type TodoRowContent } from "./TodoRow";

const IMAGE_SIZE = 96;

interface FolderTodoProps {
  folder: FolderFindingsOptions;
  stats: FolderStats;
  lives: Lives;
  /** The photos that cannot have been taken on their date. */
  impossibleDates: Set<string>;
  progress: TodoProgress;
  scans: ScanFindings;
  printedDates: ReturnType<typeof usePrintedDates>;
  sameEvents: SameEventsFound;
  people: PeopleAnalysis;
  births: BirthYearsFound;
  language: UILanguage;
  t: TranslationCatalog;
  runCommand: RunCommand;
  onQuickLook: (filePath: string) => void;
  onShowImpossibleDates: () => void;
  onEdited: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onReloadNeeded: () => Promise<void>;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** Each photo once, even when several proposals talk about it. */
function countPhotos(paths: string[]): number {
  return new Set(paths).size;
}

function pathsOf(photos: MediaMetadataDTO[]): string[] {
  return photos.map(({ filePath }) => filePath);
}

/** What a folder asks from the person, in one list. Each row opens its tool. */
export function FolderTodo({
  folder,
  stats,
  lives,
  impossibleDates,
  progress,
  scans,
  printedDates,
  sameEvents,
  people,
  births,
  language,
  t,
  runCommand,
  onQuickLook,
  onShowImpossibleDates,
  onEdited,
  onReloadNeeded,
  onStatusNotice,
  onError,
}: FolderTodoProps) {
  const { items, streamingMetadata } = folder;
  const review = useReviewSuggestions({
    ...folder,
    faceGroups: people.groups,
    insights: scans.insights,
    dismissedKeys: scans.dismissedKeys,
    eventPlacedPaths: sameEvents.placedPaths,
    printedDates: printedDates.folders,
  });

  const impossible = streamingMetadata
    ? []
    : items.filter(({ filePath }) => impossibleDates.has(filePath));
  const waitingFolders = printedDates.folders.filter(isWaiting);
  const printed = waitingFolders.flatMap(({ days }) => days.flatMap(({ photos }) => photos));
  const inEvents = sameEvents.events.flatMap(({ photos }) => photos);
  const keyPhotos = sameEvents.key.photos;
  /** The last answer is still being checked. */
  const checked = sameEvents.key.checked;
  const ofKeyPhotos = (keyPhotos.length > 0 || !checked ? keyPhotos : [checked]).flatMap(
    ({ event }) => event.photos,
  );
  const faces = people.groups.flatMap((group) => group.faces);
  const withoutBirth = [...births.people.map(({ name }) => name), ...births.withoutContact];
  const birthKeys = new Set(withoutBirth.map((name) => name.toLowerCase()));
  const ofBirths = items.filter((photo) =>
    photoPeople(photo).some((name) => birthKeys.has(name.toLowerCase())),
  );
  const suggested = [
    ...review.dates.flatMap(({ filePaths }) => filePaths),
    ...review.places.flatMap(({ filePaths }) => filePaths),
    ...review.captions.map(({ photo }) => photo.filePath),
  ];
  const suggestedPaths = new Set(suggested);
  const toRetouch = [
    ...review.rotations.flatMap(({ photos }) => photos),
    ...review.faded.map(({ photo }) => photo),
  ];
  const counts: Record<TodoRowID, number> = {
    impossibleDate: impossible.length,
    printedDates: countPhotos(pathsOf(printed)),
    keyPhotos: countPhotos(pathsOf(ofKeyPhotos)),
    sameEvents: countPhotos(pathsOf(inEvents)),
    faces: countPhotos(faces.map(({ filePath }) => filePath)),
    births: ofBirths.length,
    suggestions: suggestedPaths.size,
    retouches: countPhotos(pathsOf(toRetouch)),
  };
  const order = orderRows(counts, progress.kept);
  const shown = progress.showsAll ? order : firstRows(order);

  const usedPaths = new Set<string>();
  /** One of these photos, and not the one of another row when there is a choice. */
  const thumb = (photos: MediaMetadataDTO[]) => {
    const photo = photos.find(({ filePath }) => !usedPaths.has(filePath)) ?? photos[0];
    if (!photo) return undefined;
    usedPaths.add(photo.filePath);
    return buildThumbUrl(photo.filePath, IMAGE_SIZE, { mtime: photo.modifiedAtUnixMs });
  };
  const shared = { t, onQuickLook, onError };
  const row = (id: TodoRowID): TodoRowContent => {
    const count = counts[id];
    switch (id) {
      case "impossibleDate":
        return {
          icon: "calendar",
          title: t.todoImpossibleDate,
          detail: fill(t.todoImpossibleDateDetail, { count }),
          imageUrl: thumb(impossible),
          actionLabel: t.todoCorrect,
          panel: null,
        };
      case "printedDates":
        return {
          icon: "calendar",
          title: t.printedDatesHeading,
          detail: fill(t.todoPrintedDatesDetail, { count, folders: waitingFolders.length }),
          imageUrl: thumb(printed),
          actionLabel: t.todoOpen,
          panel: (
            <PrintedDates
              {...shared}
              folders={waitingFolders}
              language={language}
              runCommand={runCommand}
              onEdited={onEdited}
              onAnswered={showPrintedAnswer}
              onDismiss={scans.dismiss}
            />
          ),
        };
      case "keyPhotos":
        return {
          icon: "calendar",
          title: fill(t.keyPhotosTitle, { count: Math.max(keyPhotos.length, 1) }),
          detail: fill(t.keyPhotosDetail, { count }),
          imageUrl: thumb(
            keyPhotos.flatMap(({ filePath, event }) =>
              event.photos.filter((photo) => photo.filePath === filePath),
            ),
          ),
          actionLabel: t.todoOpen,
          panel: (
            <KeyPhotos
              {...shared}
              found={sameEvents}
              language={language}
              runCommand={runCommand}
              onEdited={onEdited}
              onStatusNotice={onStatusNotice}
            />
          ),
        };
      case "sameEvents":
        return {
          icon: "photo.on.rectangle",
          title: t.sameEventsHeading,
          detail: fill(t.todoSameEventsDetail, { count, events: sameEvents.events.length }),
          imageUrl: thumb(inEvents),
          actionLabel: t.todoOpen,
          panel: (
            <SameEvents
              {...shared}
              found={sameEvents}
              runCommand={runCommand}
              onEdited={onEdited}
              onStatusNotice={onStatusNotice}
            />
          ),
        };
      case "faces":
        return {
          icon: "person.crop.circle",
          title: t.peopleClusterWhoIsThis,
          detail: fill(t.todoFacesDetail, { count, people: people.groups.length }),
          imageUrl: faceThumbUrl(faces[0], faces[0].faceRegion, IMAGE_SIZE),
          actionLabel: t.todoOpen,
          panel: (
            <FaceGroups
              {...shared}
              people={people}
              knownPeopleNames={stats.people.map(({ name }) => name)}
              onBatchApplied={onEdited}
            />
          ),
        };
      case "births": {
        const matches = births.people.length;
        return {
          icon: "person.crop.circle",
          title: t.birthsHeading,
          detail:
            matches > 0
              ? fill(t.todoBirthsFoundDetail, { count: matches })
              : fill(t.todoBirthsDetail, { count: withoutBirth.length }),
          imageUrl: stats.people.find(({ key }) => birthKeys.has(key))?.portraitUrl,
          actionLabel: matches > 0 ? t.todoOpen : t.birthsAskMacAction,
          onOpen: matches === 0 && births.canAsk ? births.askMac : undefined,
          panel: (
            <BirthYears
              found={births}
              lives={lives}
              t={t}
              runCommand={runCommand}
              onStatusNotice={onStatusNotice}
              onError={onError}
            />
          ),
        };
      }
      case "suggestions":
        return {
          icon: "sparkles",
          title: t.aiQueueHeading,
          detail: fill(t.todoSuggestionsDetail, { count }),
          imageUrl: thumb(items.filter(({ filePath }) => suggestedPaths.has(filePath))),
          actionLabel: t.todoOpen,
          panel: (
            <Suggestions
              {...shared}
              found={review}
              onBatchApplied={onEdited}
              onFacesNamed={people.analyze}
              onDismiss={scans.dismiss}
            />
          ),
        };
      case "retouches":
        return {
          icon: "crop",
          title: t.todoRetouches,
          detail: fill(t.todoRetouchesDetail, { count }),
          imageUrl: thumb(toRetouch),
          actionLabel: t.todoOpen,
          panel: (
            <Retouches
              {...shared}
              found={review}
              onBatchApplied={onEdited}
              onReloadNeeded={onReloadNeeded}
              onRotated={scans.forgetRotations}
              onDismiss={scans.dismiss}
            />
          ),
        };
    }
  };

  async function showPrintedAnswer() {
    // In this order, a hidden date never comes back for a moment in the other suggestions.
    await scans.refresh();
    await printedDates.refresh();
  }

  let list: ReactNode;
  if (order.length > 0) {
    list = (
      <ul className="todo-list">
        {shown.map((id) => (
          <TodoRow
            key={id}
            id={id}
            row={row(id)}
            isOpen={progress.openID === id}
            t={t}
            onToggle={() =>
              id === "impossibleDate" ? onShowImpossibleDates() : progress.toggle(id, order)
            }
          />
        ))}
      </ul>
    );
  } else {
    const isReading = streamingMetadata || people.isAnalyzing;
    list = <p className="form-row-hint">{isReading ? t.todoReading : t.todoNothing}</p>;
  }

  return (
    <section className="grouped-tray overview-section" data-testid="folder-todo">
      <h3 className="studio-card-title">{t.todoHeading}</h3>
      {list}
      {shown.length < order.length && (
        <button
          type="button"
          className="btn btn-quiet todo-show-all"
          onClick={() => progress.showAll()}
        >
          {fill(t.todoShowAll, { count: order.length })}
        </button>
      )}
      <PrintedDatesAnswered
        folders={printedDates.folders.filter((folder) => !isWaiting(folder))}
        t={t}
        runCommand={runCommand}
        onAnswered={showPrintedAnswer}
        onError={onError}
      />
      <UnclearFolders folders={sameEvents.unclearFolders} t={t} />
    </section>
  );
}
