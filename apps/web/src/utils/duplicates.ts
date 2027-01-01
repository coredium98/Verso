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

export function describeDetail({ kind, text }: WrittenDetailDTO, language: UILanguage): string {
  return (kind === "date" && formatExistingExifDate(text, language)) || text;
}

/** What no photo says anymore once `leaving` are gone, each once. */
export function detailsLostWithout(
  leaving: DuplicateScanMemberDTO[],
  members: DuplicateScanMemberDTO[],
): WrittenDetailDTO[] {
  const keyOf = ({ kind, text }: WrittenDetailDTO) => `${kind}:${text}`;
  const stays = members.filter((copy) => !leaving.includes(copy));
  const known = new Set(stays.flatMap(({ details }) => details).map(keyOf));
  const written = leaving.flatMap(({ details }) => details);
  const lost = new Map(written.map((detail) => [keyOf(detail), detail]));
  return [...lost].filter(([key]) => !known.has(key)).map(([, detail]) => detail);
}
