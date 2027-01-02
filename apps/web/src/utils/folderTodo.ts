import type {
  CaptionSuggestionDTO,
  DateGroupDTO,
  EventGroupDTO,
  FaceGroupDTO,
  FaceToNameDTO,
  FolderTodoDTO,
  KeyPhotoDTO,
  MediaMetadataDTO,
  NamedEventDTO,
  PlaceGroupDTO,
  PrintedDatesFolderDTO,
  PrintedDayDTO,
} from "../types/domain";

/** What the core says of some photos, with the photos themselves. */
type WithPhotos<T> = Omit<T, "filePaths"> & { photos: MediaMetadataDTO[] };
export type SameEvent = WithPhotos<EventGroupDTO>;
export type NamedEvent = WithPhotos<NamedEventDTO>;
export type KeyPhoto = Omit<KeyPhotoDTO, "event"> & { event: SameEvent };
export type PrintedDay = WithPhotos<PrintedDayDTO>;
export type PrintedDatesFolder = Omit<PrintedDatesFolderDTO, "days"> & { days: PrintedDay[] };
export type DateGroup = WithPhotos<DateGroupDTO>;
export type PlaceGroup = WithPhotos<PlaceGroupDTO>;
export type CaptionSuggestion = CaptionSuggestionDTO & { photo: MediaMetadataDTO };
export interface RotationGroup {
  degrees: number;
  photos: MediaMetadataDTO[];
}
export interface FadedPhoto {
  photo: MediaMetadataDTO;
  cast: string;
}

export interface FolderTodo {
  rows: FolderTodoDTO["rows"];
  printedDates: PrintedDatesFolder[];
  answeredPrintedDates: PrintedDatesFolder[];
  keyPhotos: KeyPhoto[];
  events: NamedEvent[];
  faces: FaceGroupDTO[];
  births: FolderTodoDTO["births"];
  dates: DateGroup[];
  places: PlaceGroup[];
  captions: CaptionSuggestion[];
  safeCount: number;
  rotations: RotationGroup[];
  faded: FadedPhoto[];
  duplicateGroups: FolderTodoDTO["duplicateGroups"];
  cameraNames: FolderTodoDTO["cameraNames"];
}

export function facesOf(groups: FaceGroupDTO[]): FaceToNameDTO[] {
  return groups.flatMap(({ tiles }) => tiles.flat());
}

export function pathsOf(photos: MediaMetadataDTO[]): string[] {
  return photos.map(({ filePath }) => filePath);
}

/** Finds the photos that the core names. A photo that just left the folder is not there any more. */
export function withPhotos(todo: FolderTodoDTO, items: MediaMetadataDTO[]): FolderTodo {
  const byPath = new Map(items.map((item) => [item.filePath, item]));
  const show = <T extends { filePaths: string[] }>({ filePaths, ...group }: T) => ({
    ...group,
    photos: filePaths.flatMap((path) => byPath.get(path) ?? []),
  });
  const showAll = <T extends { filePaths: string[] }>(groups: T[]) =>
    groups.map(show).filter(({ photos }) => photos.length > 0);
  const showPhoto = <T extends { filePath: string }>(found: T[]) =>
    found.flatMap((entry) => {
      const photo = byPath.get(entry.filePath);
      return photo ? [{ ...entry, photo }] : [];
    });
  const printed = (folders: PrintedDatesFolderDTO[]) =>
    folders.map((folder) => ({ ...folder, days: showAll(folder.days) }));
  const { dates, places, captions } = todo.suggestions;
  return {
    ...todo,
    printedDates: printed(todo.printedDates).filter(({ days }) => days.length > 0),
    answeredPrintedDates: printed(todo.answeredPrintedDates),
    keyPhotos: todo.keyPhotos
      .map((key) => ({ ...key, event: show(key.event) }))
      .filter(({ event }) => event.photos.length > 0),
    events: showAll(todo.events),
    dates: showAll(dates),
    places: showAll(places),
    captions: showPhoto(captions),
    rotations: showAll(todo.rotations),
    faded: showPhoto(todo.faded),
  };
}
