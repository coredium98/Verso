import { useCallback, useEffect } from "react";
import { versoBridge } from "../bridge/client";
import { useScopedState } from "./useScopedState";

interface ContactSearchOptions {
  minLength?: number;
  pauseMs?: number;
}

/** Names for what the person types, from Apple Contacts and from the contacts they imported. */
export function useContactSearch(
  text: string,
  { minLength = 2, pauseMs = 180 }: ContactSearchOptions = {},
) {
  const query = text.trim();
  const isLongEnough = query.length >= minLength;
  const [contacts, setContacts] = useScopedState<string[]>(isLongEnough, []);

  useEffect(() => {
    if (!isLongEnough) return;
    let isCurrent = true;
    const show = (names: string[]) => {
      if (isCurrent) setContacts(names);
    };
    const timer = window.setTimeout(() => {
      void versoBridge
        .invoke("searchContacts", { query })
        .then(show)
        .catch(() => show([]));
    }, pauseMs);
    return () => {
      isCurrent = false;
      window.clearTimeout(timer);
    };
  }, [isLongEnough, pauseMs, query, setContacts]);

  /** Shows a contact that was just created. */
  const addContact = useCallback(
    (name: string) => {
      const isSame = (contact: string) => contact.toLowerCase() === name.toLowerCase();
      setContacts((current) => (current.some(isSame) ? current : [name, ...current]));
    },
    [setContacts],
  );

  return {
    contacts,
    addContact,
    /** The whole name is already in Contacts. */
    hasExactContact: contacts.some((name) => name.trim().toLowerCase() === query.toLowerCase()),
  };
}

/** Contacts, then people of the folder, without the name that is already typed. */
export function suggestNames(text: string, contacts: string[], known: string[], limit: number) {
  const query = text.trim().toLowerCase();
  const seen = new Set([query]);
  return [
    ...contacts.map((name) => ({ name, isContact: true })),
    ...known
      .filter((name) => name.toLowerCase().includes(query))
      .map((name) => ({ name, isContact: false })),
  ]
    .filter(({ name }) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}
