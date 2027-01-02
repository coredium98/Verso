import type { ReactNode } from "react";
import { useBirthYears } from "../../hooks/useBirthYears";
import type { FolderTodoFound } from "../../hooks/useFolderTodo";
import { useKeyPhotos } from "../../hooks/useKeyPhotos";
import type { RunCommand } from "../../hooks/usePhotoFiles";
import type { TodoProgress } from "../../hooks/useTodoProgress";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type {
  ApplyMetadataBatchResultDTO,
  Lives,
  MediaMetadataDTO,
  TodoRowDTO,
  UILanguage,
} from "../../types/domain";
import type { FolderTodo as FoundTodo } from "../../utils/folderTodo";
import { portraitUrl } from "../../utils/thumbUrl";
import { BirthYears } from "../BirthYears";
import { FaceGroups } from "../people/FaceGroups";
import { KeyPhotoEvent, KeyPhotos } from "../KeyPhotos";
import { PrintedDates, PrintedDatesAnswered } from "../PrintedDates";
import { Retouches } from "../review/Retouches";
import { Suggestions } from "../review/Suggestions";
import { SameEvents } from "../SameEvents";
import { CameraNames } from "./CameraNames";
import { TodoRow, type TodoRowContent } from "./TodoRow";

const IMAGE_SIZE = 96;

interface FolderTodoProps {
  folder: { ruleID: string; relativeSubfolderPath: string | null };
  photos: Map<string, MediaMetadataDTO>;
  found: FolderTodoFound;
  lives: Lives;
  knownPeople: string[];
  progress: TodoProgress;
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

/** What a folder asks from the person, in one list. Each row opens its tool. */
export function FolderTodo({
  folder,
  photos,
  found: { todo, refresh, dismiss, isReading },
  lives,
  knownPeople,
  progress,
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
  const scope = `${folder.ruleID}::${folder.relativeSubfolderPath ?? ""}`;
  const keyPhotos = useKeyPhotos(scope, todo?.keyPhotos);
  const births = useBirthYears({ found: todo?.births, runCommand, refresh, dismiss });

  const shared = { t, onQuickLook, onError };
  const answers = { t, runCommand, onEdited, onStatusNotice, onError, dismiss, refresh };
  const row = ({ kind, photoCount: count, picture }: TodoRowDTO, todo: FoundTodo) => {
    const imageUrl = portraitUrl(picture, IMAGE_SIZE, photos.get(picture.filePath));
    return { imageUrl, ...describe(kind, count, todo) };
  };
  const describe = (
    kind: TodoRowDTO["kind"],
    count: number,
    todo: FoundTodo,
  ): Omit<TodoRowContent, "imageUrl"> => {
    switch (kind) {
      case "impossibleDate":
        return {
          icon: "calendar",
          title: t.todoImpossibleDate,
          detail: fill(t.todoImpossibleDateDetail, { count }),
          actionLabel: t.todoCorrect,
          panel: null,
        };
      case "printedDates":
        return {
          icon: "calendar",
          title: t.printedDatesHeading,
          detail: fill(t.todoPrintedDatesDetail, { count, folders: todo.printedDates.length }),
          actionLabel: t.todoOpen,
          panel: (
            <PrintedDates
              {...shared}
              folders={todo.printedDates}
              language={language}
              runCommand={runCommand}
              onEdited={onEdited}
              onAnswered={refresh}
              onDismiss={dismiss}
            />
          ),
        };
      case "keyPhotos":
        return {
          icon: "calendar",
          title: fill(t.keyPhotosTitle, { count: keyPhotos.photos.length }),
          detail: fill(t.keyPhotosDetail, { count: keyPhotos.photoCount }),
          actionLabel: t.todoOpen,
          panel: (
            <KeyPhotos
              {...shared}
              found={keyPhotos}
              language={language}
              onEdited={onEdited}
              dismiss={dismiss}
              refresh={refresh}
            />
          ),
        };
      case "sameEvents":
        return {
          icon: "photo.on.rectangle",
          title: t.sameEventsHeading,
          detail: fill(t.todoSameEventsDetail, { count, events: todo.events.length }),
          actionLabel: t.todoOpen,
          panel: <SameEvents events={todo.events} onQuickLook={onQuickLook} {...answers} />,
        };
      case "faces":
        return {
          icon: "person.crop.circle",
          title: t.peopleClusterWhoIsThis,
          detail: fill(t.todoFacesDetail, { count, people: todo.faces.length }),
          actionLabel: t.todoOpen,
          panel: (
            <FaceGroups
              {...shared}
              scope={scope}
              groups={todo.faces}
              refresh={refresh}
              knownPeopleNames={knownPeople}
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
              : fill(t.todoBirthsDetail, { count: births.withoutContact.length }),
          actionLabel: matches > 0 ? t.todoOpen : t.birthsAnswerAction,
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
          actionLabel: t.todoOpen,
          panel: (
            <Suggestions
              {...shared}
              found={todo}
              onBatchApplied={onEdited}
              onAnswered={refresh}
              onDismiss={dismiss}
            />
          ),
        };
      case "retouches":
        return {
          icon: "crop",
          title: t.todoRetouches,
          detail: fill(t.todoRetouchesDetail, { count }),
          actionLabel: t.todoOpen,
          panel: (
            <Retouches
              {...shared}
              found={todo}
              onBatchApplied={onEdited}
              onReloadNeeded={onReloadNeeded}
              onAnswered={refresh}
              onDismiss={dismiss}
            />
          ),
        };
      case "cameraNames":
        return {
          icon: "photo.on.rectangle",
          title: fill(t.cameraNamesTitle, { count }),
          detail: t.cameraNamesDetail,
          actionLabel: t.todoOpen,
          panel: (
            <CameraNames
              folder={folder}
              names={todo.cameraNames}
              t={t}
              runCommand={runCommand}
              refresh={refresh}
              dismiss={dismiss}
              onError={onError}
            />
          ),
        };
    }
  };

  // The event of a photo that was just dated was already seen: it is not asked about twice.
  const rows = (todo?.rows ?? []).filter(
    ({ kind }) => kind !== "keyPhotos" || keyPhotos.photos.length > 0,
  );
  const order = rows.map(({ kind }) => kind);
  const shown = progress.showsAll ? rows : rows.filter(({ isFirst }) => isFirst);
  let list: ReactNode;
  if (todo && rows.length > 0) {
    list = (
      <ul className="todo-list">
        {shown.map((entry) => (
          <TodoRow
            key={entry.kind}
            id={entry.kind}
            row={row(entry, todo)}
            isOpen={progress.openID === entry.kind}
            t={t}
            onToggle={() =>
              entry.kind === "impossibleDate"
                ? onShowImpossibleDates()
                : progress.toggle(entry.kind, order)
            }
          />
        ))}
      </ul>
    );
  } else {
    list = <p className="form-row-hint">{isReading ? t.todoReading : t.todoNothing}</p>;
  }

  return (
    <section className="grouped-tray overview-section" data-testid="folder-todo">
      <h3 className="studio-card-title">{t.todoHeading}</h3>
      {list}
      {shown.length < rows.length && (
        <button
          type="button"
          className="btn btn-quiet todo-show-all"
          onClick={() => progress.showAll()}
        >
          {fill(t.todoShowAll, { count: rows.length })}
        </button>
      )}
      <KeyPhotoEvent found={keyPhotos} {...answers} />
      <PrintedDatesAnswered
        folders={todo?.answeredPrintedDates ?? []}
        t={t}
        runCommand={runCommand}
        onAnswered={refresh}
        onError={onError}
      />
    </section>
  );
}
