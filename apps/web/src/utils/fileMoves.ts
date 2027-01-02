import type { RenameRecordDTO } from "../types/domain";

/** From one place to another, for a photo or a folder. */
interface Move {
  from: string;
  to: string;
}

/** The screen can be late by a few moves, never by that many. */
const MAX_MOVES = 1000;

/** What Verso moved or renamed since the window opened, undos included, in order. */
let moves: Move[] = [];
let known: RenameRecordDTO[] | null = null;

/** Windows can write a path in both ways. */
const plain = (path: string) => path.replaceAll("\\", "/");

function moveOf(record: RenameRecordDTO): Move {
  const { originalDirectory, directoryPath, originalFilename, destinationPath } = record;
  return {
    from: plain(`${originalDirectory ?? directoryPath}/${originalFilename}`),
    to: plain(destinationPath),
  };
}

/** Learns where the files went from the latest actions, which come newest first. */
export function noteMoves(activity: RenameRecordDTO[]): void {
  if (known === activity) return;
  if (known) {
    const before = new Set(known.map(({ id }) => id));
    const after = new Set(activity.map(({ id }) => id));
    const undone = known.filter(({ id }) => !after.has(id)).map(moveOf);
    const done = activity.filter(({ id }) => !before.has(id)).map(moveOf);
    moves.push(...undone.map(({ from, to }) => ({ from: to, to: from })), ...done.reverse());
    moves = moves.slice(-MAX_MOVES);
  }
  known = activity;
}

const isInside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

function placeNow(path: string): string {
  let place = plain(path);
  // Another file can have had this name before.
  const last = moves.map(({ from }) => isInside(place, from)).lastIndexOf(true);
  if (last === -1) return place;
  for (const { from, to } of moves.slice(last)) {
    if (isInside(place, from)) place = to + place.slice(from.length);
  }
  return place;
}

/** Where each of these files or folders is now among the present ones, if it still is there. */
export function followPaths(paths: Iterable<string>, present: string[]): Array<string | undefined> {
  const isPresent = new Set(present);
  let byPlace: Map<string, string> | null = null;
  return Array.from(paths, (path) => {
    if (isPresent.has(path)) return path;
    byPlace ??= new Map(present.map((other) => [plain(other), other]));
    return byPlace.get(placeNow(path));
  });
}
