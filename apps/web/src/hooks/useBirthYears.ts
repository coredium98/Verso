import { useMemo } from "react";
import { versoBridge } from "../bridge/client";
import type { BirthYearsDTO, Lives } from "../types/domain";
import { useAction } from "./useAction";
import { useFolderFindings, type FolderFindingsOptions } from "./useFolderFindings";
import { useScopedState } from "./useScopedState";

const NOTHING: BirthYearsDTO = { people: [], unknown: [], canAsk: false };

interface BirthYearsOptions extends FolderFindingsOptions {
  lives: Lives;
  /** Everyone in the folder. Naming someone gives one more person to look for. */
  peopleNames: string[];
  dismissedKeys: Set<string>;
  dismiss: (keys: string[]) => void;
  onError: (message: string) => void;
}

function readBirthYears(folder: { ruleID: string; relativeSubfolderPath: string | null }) {
  return versoBridge.invoke("findBirthYears", folder);
}

function dismissKey(name: string): string {
  return `birth:${name.toLowerCase()}`;
}

/** The people of a folder without a birth year, and what the contacts say of them. */
export function useBirthYears({
  lives,
  peopleNames,
  dismissedKeys,
  dismiss,
  onError,
  ...folder
}: BirthYearsOptions) {
  const { ruleID, relativeSubfolderPath } = folder;
  const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
  const [found, setFound] = useScopedState<BirthYearsDTO>(scopeKey, NOTHING);
  const refresh = useFolderFindings(folder, readBirthYears, setFound, peopleNames.length);
  const { running, run } = useAction<"ask">(onError);

  const { people, withoutContact } = useMemo(() => {
    const isWaiting = (name: string) =>
      lives.birthYears[name.toLowerCase()] === undefined && !dismissedKeys.has(dismissKey(name));
    const inContacts = new Set(found.people.map(({ name }) => name.toLowerCase()));
    const rankOf = new Map(peopleNames.map((name, index) => [name.toLowerCase(), index]));
    const rank = (name: string) => rankOf.get(name.toLowerCase()) ?? peopleNames.length;
    return {
      people: found.people.filter(({ name }) => isWaiting(name)),
      /** Those who are in the most photos come first. */
      withoutContact: found.unknown
        .filter((name) => isWaiting(name) && !inContacts.has(name.toLowerCase()))
        .sort((a, b) => rank(a) - rank(b)),
    };
  }, [dismissedKeys, found, lives, peopleNames]);

  return {
    people,
    withoutContact,
    canAsk: found.canAsk,
    isAsking: running !== null,
    /** macOS asks the person if Verso can read the contacts, or says where to change the answer. */
    askMac: () =>
      void run("ask", async () =>
        setFound(
          await versoBridge.invoke("findBirthYears", { ruleID, relativeSubfolderPath, ask: true }),
        ),
      ),
    importContacts: async () => {
      await versoBridge.invoke("importContacts");
      await refresh();
    },
    dismiss: (names: string[]) => dismiss(names.map(dismissKey)),
  };
}

export type BirthYearsFound = ReturnType<typeof useBirthYears>;
