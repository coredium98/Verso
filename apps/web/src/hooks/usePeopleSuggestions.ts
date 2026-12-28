import { useEffect, useMemo, useState } from "react";
import { versoBridge } from "../bridge/client";

const PAUSE_BEFORE_SEARCH_MS = 180;
const LIMIT = 6;

/** The name being typed, after the last comma. */
export function lastName(people: string): string {
  return people.slice(people.lastIndexOf(",") + 1).trim();
}

export function replaceLastName(people: string, name: string): string {
  const start = people.lastIndexOf(",") + 1;
  return start > 0 ? `${people.slice(0, start)} ${name}` : name;
}

/** Names for what the person types: from Contacts, then from the photos of the folder. */
export function usePeopleSuggestions(people: string, knownPeople: string[]) {
  const typed = lastName(people);
  const [contacts, setContacts] = useState<string[]>([]);

  useEffect(() => {
    if (typed.length < 2) {
      setContacts([]);
      return;
    }
    let isCurrent = true;
    const show = (names: string[]) => {
      if (isCurrent) setContacts(names);
    };
    const timer = window.setTimeout(() => {
      void versoBridge
        .invoke("searchContacts", { query: typed })
        .then(show)
        .catch(() => show([]));
    }, PAUSE_BEFORE_SEARCH_MS);
    return () => {
      isCurrent = false;
      window.clearTimeout(timer);
    };
  }, [typed]);

  const suggestions = useMemo(() => {
    const query = typed.toLowerCase();
    if (query.length < 2) return [];
    const seen = new Set([query]);
    const isNew = ({ name }: { name: string }) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    };
    return [
      ...contacts.map((name) => ({ name, isContact: true })),
      ...knownPeople
        .filter((name) => name.toLowerCase().includes(query))
        .map((name) => ({ name, isContact: false })),
    ]
      .filter(isNew)
      .slice(0, LIMIT);
  }, [contacts, knownPeople, typed]);

  return {
    typed,
    suggestions,
    isContact: contacts.some((name) => name.trim().toLowerCase() === typed.toLowerCase()),
    /** A contact that was just created. */
    addContact: (name: string) => setContacts((current) => [name, ...current]),
  };
}
