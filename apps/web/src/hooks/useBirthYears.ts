import { useCallback, useMemo } from "react";
import { versoBridge } from "../bridge/client";
import type { BirthProposalDTO, BirthYearsDTO, Lives } from "../types/domain";
import { useFolderFindings, type FolderFindingsOptions } from "./useFolderFindings";
import { useScopedState } from "./useScopedState";

const NOTHING: BirthYearsDTO = { people: [], canAsk: false };
const ASK_KEY = "birth_contacts";

interface BirthYearsOptions extends FolderFindingsOptions {
  lives: Lives;
  /** Naming someone gives one more person to look for. */
  peopleCount: number;
  dismissedKeys: Set<string>;
  dismiss: (keys: string[]) => void;
}

function readBirthYears(folder: { ruleID: string; relativeSubfolderPath: string | null }) {
  return versoBridge.invoke("findBirthYears", folder);
}

function dismissKey({ name }: BirthProposalDTO): string {
  return `birth:${name.toLowerCase()}`;
}

/** The birth years that the contacts give to the people of a folder. Nothing is saved here. */
export function useBirthYears({
  lives,
  peopleCount,
  dismissedKeys,
  dismiss,
  ...folder
}: BirthYearsOptions) {
  const { ruleID, relativeSubfolderPath } = folder;
  const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
  const [found, setFound] = useScopedState<BirthYearsDTO>(scopeKey, NOTHING);
  useFolderFindings(folder, readBirthYears, setFound, peopleCount);

  const people = useMemo(
    () =>
      found.people.filter(
        (person) =>
          lives.birthYears?.[person.name.toLowerCase()] === undefined &&
          !dismissedKeys.has(dismissKey(person)),
      ),
    [dismissedKeys, found, lives],
  );

  /** macOS asks the person if Verso can read the contacts. */
  const askMac = useCallback(async () => {
    setFound(
      await versoBridge.invoke("findBirthYears", { ruleID, relativeSubfolderPath, ask: true }),
    );
  }, [relativeSubfolderPath, ruleID, setFound]);

  return {
    people,
    canAsk: found.canAsk && !dismissedKeys.has(ASK_KEY),
    askMac,
    dismissPeople: () => dismiss(people.map(dismissKey)),
    dismissAsk: () => dismiss([ASK_KEY]),
  };
}

export type BirthYearsFound = ReturnType<typeof useBirthYears>;
