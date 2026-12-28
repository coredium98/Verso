import { useMemo } from "react";
import { suggestNames, useContactSearch } from "./useContactSearch";

const MIN_LENGTH = 2;
const LIMIT = 6;

export function replaceLastName(people: string, name: string): string {
  const start = people.lastIndexOf(",") + 1;
  return start > 0 ? `${people.slice(0, start)} ${name}` : name;
}

/** Names for a list such as "Paul, Je": they complete the last one. */
export function usePeopleSuggestions(people: string, knownPeople: string[]) {
  const typed = people.slice(people.lastIndexOf(",") + 1).trim();
  const { contacts, addContact, hasExactContact } = useContactSearch(typed, {
    minLength: MIN_LENGTH,
  });
  const suggestions = useMemo(
    () => (typed.length < MIN_LENGTH ? [] : suggestNames(typed, contacts, knownPeople, LIMIT)),
    [contacts, knownPeople, typed],
  );
  return { typed, suggestions, isContact: hasExactContact, addContact };
}
