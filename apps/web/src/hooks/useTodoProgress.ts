import { useState } from "react";
import type { TodoRowID } from "../utils/todoRows";
import { useChange } from "./useScopedState";

interface Progress {
  /** The order of the rows when the person started to work. */
  kept: TodoRowID[];
  openID: TodoRowID | null;
  showsAll: boolean;
}

const START: Progress = { kept: [], openID: null, showsAll: false };

/** Where the person is in the list of a folder. It stays when they look at some photos and return. */
export function useTodoProgress(scope: string) {
  const [progress, setProgress] = useState(START);
  useChange(scope, () => setProgress(START));
  return {
    ...progress,
    /** Opens a row, or closes it. From now on, `order` does not move. */
    toggle: (id: TodoRowID, order: TodoRowID[]) =>
      setProgress((current) => ({
        ...current,
        kept: order,
        openID: current.openID === id ? null : id,
      })),
    showAll: () => setProgress((current) => ({ ...current, showsAll: true })),
  };
}

export type TodoProgress = ReturnType<typeof useTodoProgress>;
