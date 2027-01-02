import type { UILanguage } from "../types/domain";
import { enCatalog } from "./en";
import { withFrenchSpaces, withSingularZero } from "./fill";
import { frCatalog } from "./fr";
import type { TranslationCatalog } from "./types";

const catalogs: Record<UILanguage, TranslationCatalog> = {
  en: enCatalog,
  fr: withSingularZero(frCatalog),
};

export function getCatalog(language: UILanguage): TranslationCatalog {
  return catalogs[language] ?? catalogs.fr;
}

const shownCatalogs = { en: catalogs.en, fr: withFrenchSpaces(catalogs.fr) };

/** The texts of the window. A test reads the plain ones, as the page gives them back. */
export function getShownCatalog(language: UILanguage): TranslationCatalog {
  return shownCatalogs[language] ?? shownCatalogs.fr;
}

export type { TranslationCatalog };
