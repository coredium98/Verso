import { versoBridge } from "../bridge/client";
import type { BirthYearsDTO } from "../types/domain";

const NOTHING: BirthYearsDTO = { people: [], unknown: [] };

interface BirthYearsOptions {
  found?: BirthYearsDTO;
  refresh: () => Promise<void>;
  dismiss: (keys: string[]) => Promise<void>;
}

/** The people of a folder without a birth year, and what the contacts say of them. */
export function useBirthYears({ found = NOTHING, refresh, dismiss }: BirthYearsOptions) {
  return {
    people: found.people,
    withoutContact: found.unknown,
    importContacts: async () => {
      await versoBridge.invoke("importContacts");
      await refresh();
    },
    dismiss: (names: string[]) => dismiss(names.map((name) => `birth:${name.toLowerCase()}`)),
  };
}

export type BirthYearsFound = ReturnType<typeof useBirthYears>;
