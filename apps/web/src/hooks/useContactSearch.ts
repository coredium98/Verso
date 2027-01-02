import { useEffect } from "react";
import { versoBridge } from "../bridge/client";
import { useScopedState } from "./useScopedState";

interface ContactSearchOptions {
  minLength?: number;
  pauseMs?: number;
}

/** Names for what the person types, from the contacts they imported. */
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

  return contacts;
}

/** Contacts, then people of the folder. The name that is typed in full comes first. */
export function suggestNames(text: string, contacts: string[], known: string[], limit: number) {
  const query = text.trim().toLowerCase();
  const seen = new Set<string>();
  const names = [
    ...contacts.map((name) => ({ name, isContact: true })),
    ...known
      .filter((name) => name.toLowerCase().includes(query))
      .map((name) => ({ name, isContact: false })),
  ].filter(({ name }) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const isTyped = ({ name }: { name: string }) => name.toLowerCase() === query;
  return [...names.filter(isTyped), ...names.filter((name) => !isTyped(name))].slice(0, limit);
}
