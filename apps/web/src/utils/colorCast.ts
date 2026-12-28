import type { TranslationCatalog } from "../i18n/types";

/** What time did to the colors of a scan. */
export function colorCastLabel(cast: string, t: TranslationCatalog): string {
  switch (cast) {
    case "warm_yellow":
      return t.restoreCastWarmYellow;
    case "magenta":
      return t.restoreCastMagenta;
    case "faded":
      return t.restoreCastFaded;
    default:
      return t.restoreCastNeutral;
  }
}
