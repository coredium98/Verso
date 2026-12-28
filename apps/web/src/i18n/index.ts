import type { UILanguage } from "../types/domain";
import { detectDesktopPlatform, type DesktopPlatform } from "../utils/platform";
import { enCatalog } from "./en";
import { frCatalog } from "./fr";
import type { TranslationCatalog } from "./types";
import { windowsTexts } from "./windows";

export const catalogs: Record<UILanguage, TranslationCatalog> = {
  en: enCatalog,
  fr: frCatalog,
};

const windowsCatalogs: Record<UILanguage, TranslationCatalog> = {
  en: { ...enCatalog, ...windowsTexts.en },
  fr: { ...frCatalog, ...windowsTexts.fr },
};

export function getCatalog(
  language: UILanguage,
  platform: DesktopPlatform = detectDesktopPlatform(),
): TranslationCatalog {
  const available = platform === "windows" ? windowsCatalogs : catalogs;
  return available[language] ?? available.fr;
}

export type { TranslationCatalog };
