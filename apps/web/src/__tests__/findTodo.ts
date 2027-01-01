import type { FolderTodoDTO } from "../types/domain";
import type { Archive } from "./archive";

/** What the core asks from the person about the whole folder. */
export function findTodo({ call, ruleID }: Archive): Promise<FolderTodoDTO> {
  return call("findFolderTodo", { ruleID, relativeSubfolderPath: null });
}
