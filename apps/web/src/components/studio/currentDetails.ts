import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../../types/domain";
import { formatExistingExifDate } from "../../utils/dateParser";
import { photoPeople, photoPlace } from "../../utils/photoFields";

export interface FieldSummary {
  status: "value" | "missing" | "mixed";
  display: string;
}

export interface CurrentDetails {
  date: FieldSummary;
  place: FieldSummary;
  people: FieldSummary;
  story: FieldSummary;
}

/** One value when all the photos agree. */
function summarize(values: Array<string | null>, missing: string, mixed: string): FieldSummary {
  const present = values.filter((value) => value !== null);
  if (present.length === 0) return { status: "missing", display: missing };
  if (present.length === values.length && new Set(present).size === 1) {
    return { status: "value", display: present[0] };
  }
  return { status: "mixed", display: `${mixed} (${present.length}/${values.length})` };
}

export function describeSelection(
  items: MediaMetadataDTO[],
  language: UILanguage,
  t: TranslationCatalog,
): CurrentDetails {
  const field = (read: (item: MediaMetadataDTO) => string | null, missing: string) =>
    summarize(
      items.map((item) => read(item) || null),
      missing,
      t.studioValueMixed,
    );
  return {
    date: field(
      (item) => formatExistingExifDate(item.captureDateRaw, language),
      t.studioValueMissing,
    ),
    place: field(photoPlace, t.studioValueMissing),
    people: field((item) => photoPeople(item).join(", "), t.studioValueNone),
    story: field((item) => item.caption?.trim() ?? null, t.studioValueNone),
  };
}
