/** Everything that a folder can ask from the person, one row each. */
export type TodoRowID =
  | "impossibleDate"
  | "printedDates"
  | "keyPhotos"
  | "sameEvents"
  | "faces"
  | "births"
  | "suggestions"
  | "retouches";

/** What misleads comes first, then the answers that serve many photos, then what can wait. */
const LEVELS: Record<TodoRowID, number> = {
  impossibleDate: 1,
  printedDates: 2,
  keyPhotos: 2,
  sameEvents: 2,
  faces: 2,
  births: 2,
  suggestions: 3,
  retouches: 4,
};
const ROW_IDS = Object.keys(LEVELS) as TodoRowID[];

const MAX_ROWS = 5;
/** A birth year that is asked for stays in sight, even when other rows serve more photos. */
const ALWAYS_SHOWN: TodoRowID = "births";

/**
 * The rows that have something to ask, from the most useful one. At the same level, the row that
 * serves the most photos comes first. `kept` is the order that is already on screen: it does not
 * move while the person works, and what is found meanwhile comes after.
 */
export function orderRows(
  photoCounts: Record<TodoRowID, number>,
  kept: TodoRowID[] = [],
): TodoRowID[] {
  const found = ROW_IDS.filter((id) => photoCounts[id] > 0).sort(
    (a, b) => LEVELS[a] - LEVELS[b] || photoCounts[b] - photoCounts[a],
  );
  return [...kept.filter((id) => found.includes(id)), ...found.filter((id) => !kept.includes(id))];
}

/** The rows to show before the person asks for all of them. */
export function firstRows(ids: TodoRowID[]): TodoRowID[] {
  return ids.filter((id, index) => index < MAX_ROWS || id === ALWAYS_SHOWN);
}
