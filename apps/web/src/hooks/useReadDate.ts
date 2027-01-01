import type { TypedDateDTO, UILanguage } from "../types/domain";
import { useAnswer } from "./useAnswer";

/** What Verso understands of a typed date: `null` for no date, `undefined` until it is known. */
export function useReadDate(text: string, language: UILanguage): TypedDateDTO | null | undefined {
  const typed = text.trim();
  const { answer } = useAnswer("readDates", typed ? { texts: [typed] } : null, {
    scope: `${language}::${typed}`,
    change: language,
  });
  return typed ? answer?.[0] : null;
}
