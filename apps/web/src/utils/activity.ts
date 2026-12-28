import type { RenameRecordDTO } from "../types/domain";

/** The renames that one undo reverts: the latest one, with those made at the same time. */
export function latestBatch(activity: RenameRecordDTO[]): RenameRecordDTO[] {
  const [latest] = activity;
  if (!latest) return [];
  return latest.batchID ? activity.filter((record) => record.batchID === latest.batchID) : [latest];
}
