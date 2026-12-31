import { useSyncExternalStore } from "react";
import type { RenameRecordDTO } from "../types/domain";
import { readLayout, saveLayout } from "./layoutStorage";
import type { DraftPlace } from "./photoDraft";

/** What the person typed. A field that is absent was not touched. */
export interface TypedFields {
  date?: string;
  place?: DraftPlace;
  people?: string;
  caption?: string;
}

/** The text typed for one photo, or for several photos chosen together. */
export interface TypedDraft {
  paths: string[];
  fields: TypedFields;
  /** The renames after this date did not move the draft yet. */
  at: string;
}

type Drafts = ReadonlyMap<string, TypedDraft>;

/** The oldest are forgotten after that. */
const MAX_DRAFTS = 300;
const NOTHING: TypedFields = {};

const listeners = new Set<() => void>();
let drafts = readDrafts();

function keyOf(paths: Iterable<string>): string {
  return Array.from(paths).sort().join("\n");
}

function readDrafts(): Drafts {
  try {
    const saved = JSON.parse(readLayout("photoDrafts") ?? "[]") as TypedDraft[];
    return new Map(saved.map((draft) => [keyOf(draft.paths), draft]));
  } catch {
    return new Map();
  }
}

/** Kept on the disk, because closing the window of the Mac app ends the page without a warning. */
function replaceDrafts(next: TypedDraft[]) {
  const kept = next.slice(-MAX_DRAFTS);
  drafts = new Map(kept.map((draft) => [keyOf(draft.paths), draft]));
  try {
    saveLayout("photoDrafts", kept.length > 0 ? JSON.stringify(kept) : null);
  } catch {
    // The storage is full: the text stays until the window closes.
  }
  listeners.forEach((listener) => listener());
}

function others(key: string): TypedDraft[] {
  return Array.from(drafts.values()).filter((draft) => keyOf(draft.paths) !== key);
}

function typedFields(paths: Iterable<string>): TypedFields {
  return drafts.get(keyOf(paths))?.fields ?? NOTHING;
}

/** An `undefined` field goes back to untouched. */
export function typeFields(paths: string[], changes: TypedFields) {
  if (paths.length === 0) return;
  const merged = Object.entries({ ...typedFields(paths), ...changes });
  const fields = Object.fromEntries(merged.filter(([, value]) => value !== undefined));
  const rest = others(keyOf(paths));
  if (Object.keys(fields).length === 0) return replaceDrafts(rest);
  replaceDrafts([...rest, { paths, fields, at: new Date().toISOString() }]);
}

/** Forgets what was saved, unless the person typed something else in the meantime. */
export function forgetDraft(paths: Iterable<string>, saved?: TypedFields) {
  const key = keyOf(paths);
  if (!drafts.has(key) || (saved && drafts.get(key)?.fields !== saved)) return;
  replaceDrafts(others(key));
}

/** The text follows the photos it was typed for, unless the other ones already have a text. */
export function carryDraft(from: string[], to: string[]) {
  const draft = drafts.get(keyOf(from));
  const isShared = to.some((path) => from.includes(path));
  if (!draft || !isShared || drafts.has(keyOf(to))) return;
  replaceDrafts([...others(keyOf(from)), { ...draft, paths: to }]);
}

function moveDrafts(
  places: Map<string, string>,
  isMoved: (draft: TypedDraft) => boolean,
  at?: string,
) {
  const all = Array.from(drafts.values());
  const follows = (draft: TypedDraft) =>
    isMoved(draft) && draft.paths.some((path) => places.has(path));
  if (!all.some(follows)) return;
  replaceDrafts(
    all.map((draft) =>
      follows(draft)
        ? {
            ...draft,
            paths: draft.paths.map((path) => places.get(path) ?? path),
            at: at ?? draft.at,
          }
        : draft,
    ),
  );
}

function previousPath({
  directoryPath,
  originalDirectory,
  originalFilename,
  ...record
}: RenameRecordDTO) {
  // The separator of the computer, as in the path that the host gives.
  const separator = record.destinationPath.charAt(directoryPath.length) || "/";
  return `${originalDirectory ?? directoryPath}${separator}${originalFilename}`;
}

/** The text follows the photos that were renamed or moved after it was typed. */
export function followRenames(activity: RenameRecordDTO[]) {
  if (drafts.size === 0) return;
  // The files of one action have the same date. They can exchange their names, so they move together.
  const actions = new Map<string, Map<string, string>>();
  for (const record of activity) {
    if (record.kind === "trash") continue;
    const places = actions.get(record.timestamp) ?? new Map<string, string>();
    actions.set(record.timestamp, places.set(previousPath(record), record.destinationPath));
  }
  for (const [at, places] of Array.from(actions).sort(([a], [b]) => a.localeCompare(b))) {
    moveDrafts(places, (draft) => draft.at < at, at);
  }
}

/** The text goes back with the photos that took their previous name again. */
export function followUndo(before: RenameRecordDTO[], after: RenameRecordDTO[]) {
  const kept = new Set(after.map((record) => record.id));
  const undone = before.filter((record) => !kept.has(record.id) && record.kind !== "trash");
  const places = new Map(undone.map((record) => [record.destinationPath, previousPath(record)]));
  moveDrafts(places, () => true);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Every text that is not saved yet. */
export function useTypedDrafts(): Drafts {
  return useSyncExternalStore(subscribe, () => drafts);
}

/** What is typed for these photos. The same object until it changes. */
export function useTypedFields(paths: string[]): TypedFields {
  return useSyncExternalStore(subscribe, () => typedFields(paths));
}

export function forgetAllDrafts() {
  replaceDrafts([]);
}
