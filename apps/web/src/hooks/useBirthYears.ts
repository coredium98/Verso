import { useEffect } from "react";
import { versoBridge } from "../bridge/client";
import type { BirthYearsDTO } from "../types/domain";
import { useAnswer } from "./useAnswer";
import type { RunCommand } from "./usePhotoFiles";

const NOTHING: BirthYearsDTO = { people: [], unknown: [], withoutYear: [], taken: [] };

interface BirthYearsOptions {
  found?: BirthYearsDTO;
  runCommand: RunCommand;
  refresh: () => Promise<void>;
  dismiss: (keys: string[]) => Promise<void>;
}

const keys = (scope: string, names: string[]) =>
  names.map((name) => `${scope}:${name.toLowerCase()}`);

/** The people of a folder without a birth year, and what the contacts say of them. */
export function useBirthYears({
  found = NOTHING,
  runCommand,
  refresh,
  dismiss,
}: BirthYearsOptions) {
  const isMissing = found.unknown.length > 0;
  const { answer: contacts } = useAnswer("getContactList", isMissing ? {} : null, {
    change: found,
  });

  // The contacts just answered: the other screens learn it too.
  const hasTaken = found.taken.length > 0;
  useEffect(() => {
    if (hasTaken) void runCommand("getSnapshot");
  }, [hasTaken, runCommand]);

  return {
    people: found.people,
    withoutContact: found.unknown,
    withoutYear: found.withoutYear,
    hasContacts: (contacts?.count ?? 0) > 0,
    /** Gives the number of years that the contacts brought. */
    importContacts: async () => {
      const { newYearCount } = await versoBridge.invoke("importContacts");
      await runCommand("getSnapshot");
      await refresh();
      return newYearCount;
    },
    refuse: (names: string[]) => dismiss(keys("birth", names)),
    /** Nobody knows it today. A contact can still tell it later. */
    leaveUnknown: (name: string) => dismiss(keys("birth_unknown", [name])),
  };
}

export type BirthYearsFound = ReturnType<typeof useBirthYears>;
