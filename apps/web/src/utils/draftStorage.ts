import { useSyncExternalStore } from "react";
import { versoBridge } from "../bridge/client";
import type { TypedDraftDTO, TypedFieldsDTO } from "../types/domain";
import { readLayout, saveLayout } from "./layoutStorage";

/**
 * What the person typed and did not save yet. The core keeps it, and moves it with the photos that
 * are renamed. The screen answers at once from this copy.
 */
type Drafts = ReadonlyMap<string, TypedDraftDTO>;

const NOTHING: TypedFieldsDTO = {};

const listeners = new Set<() => void>();
let drafts: Drafts = new Map();
let isLoaded = false;
/** The latest text of each group of photos that the core does not have yet. */
const unsent = new Map<string, TypedDraftDTO>();
let sending: Promise<void> | null = null;
/** How many times the person changed a text. */
let changes = 0;
/**
 * The people typed in the large view, which are everyone in the photo. Beside the photos, the same
 * field only adds names. Without a trace of the large view, a name is added and nobody is removed.
 */
const wholeLists = new Map<string, string>();

function keyOf(paths: Iterable<string>): string {
  return Array.from(paths).sort().join("\n");
}

function replaceDrafts(next: TypedDraftDTO[]) {
  drafts = new Map(next.map((draft) => [keyOf(draft.filePaths), draft]));
  listeners.forEach((listener) => listener());
}

/** One text at a time: while the core writes one, only the latest of the others waits. */
async function sendAll() {
  for (let [entry] = unsent; entry; [entry] = unsent) {
    const [key, draft] = entry;
    unsent.delete(key);
    // Nothing is lost on the screen, and the next letter tries again.
    await versoBridge.invoke("saveDraft", draft).catch(() => {});
  }
  sending = null;
}

function save(draft: TypedDraftDTO) {
  changes += 1;
  unsent.set(keyOf(draft.filePaths), draft);
  sending ??= sendAll();
}

/** Before 1.45, this page kept the texts itself. */
function sendOldDrafts() {
  try {
    const old = JSON.parse(readLayout("photoDrafts") ?? "[]") as Array<{
      paths: string[];
      fields: TypedFieldsDTO;
    }>;
    old.forEach(({ paths, fields }) => save({ filePaths: paths, fields }));
  } catch {
    // A damaged text cannot be read later either.
  }
  saveLayout("photoDrafts", null);
}

/** Reads the texts again, with the photos where they are now. */
export async function reloadDrafts() {
  if (!isLoaded) sendOldDrafts();
  isLoaded = true;
  await sending;
  const known = changes;
  const found = await versoBridge.invoke("getDrafts").catch(() => null);
  // The person typed in the meantime: this answer is already old.
  if (sending || known !== changes) return reloadDrafts();
  if (found && JSON.stringify(found) !== JSON.stringify(Array.from(drafts.values()))) {
    replaceDrafts(found);
  }
}

/** Renamed photos take their texts with them. */
export function followPhotos() {
  if (!isLoaded || drafts.size > 0) void reloadDrafts();
}

function others(key: string): TypedDraftDTO[] {
  return Array.from(drafts.values()).filter((draft) => keyOf(draft.filePaths) !== key);
}

function typedFields(paths: Iterable<string>): TypedFieldsDTO {
  return drafts.get(keyOf(paths))?.fields ?? NOTHING;
}

function setFields(filePaths: string[], fields: TypedFieldsDTO) {
  const isEmpty = Object.keys(fields).length === 0;
  const rest = others(keyOf(filePaths));
  replaceDrafts(isEmpty ? rest : [...rest, { filePaths, fields }]);
  save({ filePaths, fields });
}

/** An `undefined` field goes back to untouched. */
export function typeFields(
  paths: string[],
  changes: TypedFieldsDTO,
  { isWholeList = false }: { isWholeList?: boolean } = {},
) {
  if (paths.length === 0) return;
  if ("people" in changes) {
    wholeLists.delete(keyOf(paths));
    if (isWholeList && changes.people !== undefined) wholeLists.set(keyOf(paths), changes.people);
  }
  const merged = Object.entries({ ...typedFields(paths), ...changes });
  setFields(paths, Object.fromEntries(merged.filter(([, value]) => value !== undefined)));
}

/** True when these people replace the ones of the photo. */
export function isWholeList(paths: string[], people: string | undefined): boolean {
  return people !== undefined && wholeLists.get(keyOf(paths)) === people;
}

/** Forgets what was saved, unless the person typed something else in the meantime. */
export function forgetDraft(paths: string[], saved?: TypedFieldsDTO) {
  if (!drafts.has(keyOf(paths))) return;
  if (saved && JSON.stringify(typedFields(paths)) !== JSON.stringify(saved)) return;
  setFields(paths, NOTHING);
}

/** More photos, or one less: a click on one photo of a group is another choice. */
export function isSameChoice(from: string[], to: string[]) {
  const kept = to.filter((path) => from.includes(path)).length;
  const isOneLess = to.length > 1 && kept === to.length && kept === from.length - 1;
  return kept === from.length || isOneLess;
}

/** The text follows the photos it was typed for, unless the other ones already have a text. */
export function carryDraft(from: string[], to: string[]) {
  const isShared = to.some((path) => from.includes(path));
  const key = keyOf(from);
  if (!drafts.has(key) || !isShared || drafts.has(keyOf(to))) return;
  const fields = typedFields(from);
  setFields(from, NOTHING);
  setFields(to, fields);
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
export function useTypedFields(paths: string[]): TypedFieldsDTO {
  return useSyncExternalStore(subscribe, () => typedFields(paths));
}

/** Forgets this copy, once the core answered about the text it is writing. */
export async function closeDrafts() {
  unsent.clear();
  wholeLists.clear();
  await sending;
  isLoaded = false;
  replaceDrafts([]);
}
