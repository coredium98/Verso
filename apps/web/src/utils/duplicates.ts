import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { DuplicateScanMemberDTO, UILanguage, WrittenDetailDTO } from "../types/domain";
import { formatBytes } from "./format";
import { formatExistingExifDate } from "./photoDate";

/** Where a copy is, its size and how sharp it is. */
export function describeCopy(
  copy: DuplicateScanMemberDTO,
  language: UILanguage,
  t: TranslationCatalog,
): string {
  const { pixelWidth, pixelHeight, sharpnessScore } = copy;
  return [
    pixelWidth && pixelHeight ? `${pixelWidth} × ${pixelHeight} px` : null,
    formatBytes(copy.fileSizeBytes, language),
    typeof sharpnessScore === "number"
      ? `${t.overviewDuplicateSharpnessLabel} ${Math.round(sharpnessScore)}/100`
      : null,
    copy.relativeFolder,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function describeDetail(
  { kind, text }: WrittenDetailDTO,
  language: UILanguage,
  t: TranslationCatalog,
): string {
  if (kind === "stars") return fill(t.ratingStarsLabel, { count: text });
  if (kind === "voice") return fill(t.duplicatesVoiceOf, { name: text });
  return (kind === "date" && formatExistingExifDate(text, language)) || text;
}
