import type {
  AnsweredPhotoDTO,
  FaceRegionDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  UILanguage,
} from "../types/domain";
import { formatExistingExifDate, parseNaturalDate } from "./dateParser";
import { buildPatch, splitNames } from "./photoDraft";
import { photoPeople, photoPlace, uniqueNames } from "./photoFields";
import { searchLocalPlaces, type PlaceSuggestion } from "./placeSearch";
import { foldText } from "./text";

/** One answer beside what the photo already says. */
export interface AnswerField {
  /** What will be saved. Nothing when it is empty. */
  value: string;
  /** What the person of the family wrote. */
  answer: string;
  /** What the photo says now. */
  current: string;
}

export interface FaceAnswer extends AnswerField {
  region: FaceRegionDTO;
}

export interface AnswerDraft {
  faces: FaceAnswer[];
  others: string;
  when: AnswerField;
  place: AnswerField;
  story: string;
}

/** An answer never replaces what the photo says, unless the person asks for it. */
function field(answer: string, current: string): AnswerField {
  return { answer, current, value: current ? "" : answer };
}

/** "Léo, Anne et Paul", as a list that Verso reads. */
function listOfNames(text: string): string[] {
  return splitNames(text.replace(/\s+(?:et|and|&)\s+|[;\n]/gi, ","));
}

function isSameFace(a: FaceRegionDTO, b: FaceRegionDTO): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) * 0.35 &&
    Math.abs(a.y - b.y) < (a.height + b.height) * 0.35
  );
}

/** What to show for a photo. `knownPeople` gives names the spelling that the person already uses. */
export function draftOfAnswer(
  { photo, faces, others, when, place, story }: AnsweredPhotoDTO,
  knownPeople: string[],
  language: UILanguage,
): AnswerDraft {
  const spelled = (name: string) =>
    knownPeople.find((known) => foldText(known) === foldText(name)) ?? name;
  return {
    faces: faces.map((region) => {
      const named = photo.faceRegions?.find((face) => face.name.trim() && isSameFace(face, region));
      return { region, ...field(spelled(region.name), named?.name.trim() ?? "") };
    }),
    others: listOfNames(others).map(spelled).join(", "),
    when: field(when, formatExistingExifDate(photo.captureDateRaw, language) ?? ""),
    place: field(place, photoPlace(photo) ?? ""),
    story,
  };
}

/** A city that Verso knows, written alone or with its region. Anything else stays as it is. */
function knownPlace(text: string): PlaceSuggestion | null {
  const [city, ...rest] = text.split(",").map(foldText);
  const isSame = (place: PlaceSuggestion) =>
    foldText(place.city) === city && rest.every((part) => foldText(place.label).includes(part));
  return searchLocalPlaces(city).find(isSame) ?? null;
}

/** What to write in the photo, or `null` when the answers add nothing. */
export function patchOfAnswer(
  photo: MediaMetadataDTO,
  draft: AnswerDraft,
  language: UILanguage,
  whenLabel: string,
): MediaMetadataPatchDTO | null {
  const when = draft.when.value.trim();
  const parsedDate = parseNaturalDate(when, language);
  const caption = photo.caption?.trim() ?? "";
  // "The year of the ice storm" is no date for a computer, but it says a lot.
  const unreadableDate = when && !parsedDate ? `${whenLabel} ${when}` : "";
  const added = [draft.story.trim(), parsedDate?.circaCaption ?? "", unreadableDate].filter(
    (text) => text && !caption.includes(text),
  );
  const already = photoPeople(photo);
  const known = new Set(already.map(foldText));
  const others = listOfNames(draft.others).filter((name) => !known.has(foldText(name)));
  const patch: MediaMetadataPatchDTO =
    buildPatch({
      // An approximate date is already among the texts to add.
      parsedDate: parsedDate && { ...parsedDate, circaCaption: undefined },
      place: { query: draft.place.value, chosen: knownPlace(draft.place.value) },
      people: others.length > 0 ? uniqueNames([...already, ...others]).join(",") : "",
      caption: added.length > 0 ? [caption, ...added].filter(Boolean).join("\n") : "",
    }) ?? {};
  const named = draft.faces.filter(({ value }) => value.trim());
  if (named.length > 0) {
    patch.addedFaceRegions = named.map(({ region, value }) => ({ ...region, name: value.trim() }));
  }
  return Object.keys(patch).length > 0 ? patch : null;
}
