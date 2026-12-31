/** The search itself is in the shared core: `crates/verso-core/src/photo_view`. */

export type SearchTokenKind = "person" | "place" | "year" | "month";

/** A detail that the person chose in the suggestions. */
export interface SearchToken {
  id: string;
  kind: SearchTokenKind;
  /** "1984", "07", "Montréal" or "Papa". */
  value: string;
  /** What the pill shows. */
  label: string;
}

export interface SearchSuggestion {
  kind: SearchTokenKind;
  value: string;
  label: string;
  count: number;
}
