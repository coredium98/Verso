import type { UILanguage } from "../types/domain";
import { enCatalog } from "./en";
import { frCatalog } from "./fr";
import type { TranslationCatalog } from "./types";

const catalogs: Record<UILanguage, TranslationCatalog> = { en: enCatalog, fr: frCatalog };

export function getCatalog(language: UILanguage): TranslationCatalog {
  return catalogs[language] ?? catalogs.fr;
}

export type { TranslationCatalog };
