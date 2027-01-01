import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { DateSuggestionDTO } from "../types/domain";

/** Why Verso proposes this date. */
export function describeDateSource(
  { source, evidence, roll }: DateSuggestionDTO,
  t: TranslationCatalog,
): string {
  switch (source) {
    case "printed":
      return fill(t.reasonPrintedDate, { date: evidence });
    case "roll":
      return fill(t.reasonSameRoll, { roll: roll ?? "", filename: evidence });
    case "filename":
      return fill(t.reasonFilename, { filename: evidence });
    case "folder":
      return fill(t.reasonFolder, { folder: evidence });
  }
}
