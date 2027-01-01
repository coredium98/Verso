import { versoBridge } from "../bridge/client";
import type { BirthYearsDTO } from "../types/domain";
import { useAction } from "./useAction";

const NOTHING: BirthYearsDTO = { people: [], unknown: [], canAsk: false };

interface BirthYearsOptions {
  ruleID: string;
  relativeSubfolderPath: string | null;
  found?: BirthYearsDTO;
  refresh: () => Promise<void>;
  dismiss: (keys: string[]) => Promise<void>;
  onError: (message: string) => void;
}

/** The people of a folder without a birth year, and what the contacts say of them. */
export function useBirthYears({
  ruleID,
  relativeSubfolderPath,
  found = NOTHING,
  refresh,
  dismiss,
  onError,
}: BirthYearsOptions) {
  const { running, run } = useAction<"ask">(onError);
  return {
    people: found.people,
    withoutContact: found.unknown,
    canAsk: found.canAsk,
    isAsking: running !== null,
    /** macOS asks the person if Verso can read the contacts, or says where to change the answer. */
    askMac: () =>
      void run("ask", async () => {
        await versoBridge.invoke("findBirthYears", { ruleID, relativeSubfolderPath, ask: true });
        await refresh();
      }),
    importContacts: async () => {
      await versoBridge.invoke("importContacts");
      await refresh();
    },
    dismiss: (names: string[]) => dismiss(names.map((name) => `birth:${name.toLowerCase()}`)),
  };
}

export type BirthYearsFound = ReturnType<typeof useBirthYears>;
