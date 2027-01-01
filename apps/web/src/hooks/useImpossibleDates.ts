import { useMemo } from "react";
import type { Lives } from "../types/domain";
import { useAnswer } from "./useAnswer";
import type { FolderFindingsOptions } from "./useFolderFindings";

/** The photos of a folder that cannot have been taken on their date. */
export function useImpossibleDates(
  { ruleID, relativeSubfolderPath, items, streamingMetadata }: FolderFindingsOptions,
  lives: Lives,
): Set<string> {
  const { answer } = useAnswer(
    "findDateProblems",
    streamingMetadata ? null : { ruleID, relativeSubfolderPath },
    {
      scope: `${ruleID}::${relativeSubfolderPath ?? ""}`,
      change: useMemo(() => [items, lives], [items, lives]),
    },
  );
  return useMemo(() => new Set(answer?.map(({ filePath }) => filePath)), [answer]);
}
