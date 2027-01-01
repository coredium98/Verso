import type {
  AnsweredPhotoDTO,
  FaceRegionDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  UILanguage,
} from "../types/domain";
import { formatExistingExifDate } from "./photoDate";
import { splitNames } from "./photoDraft";
import { photoPeople, photoPlace, uniqueNames } from "./photoFields";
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

/**
 * What to write in the photo, or `null` when the answers add nothing. `isDate` is false when Verso
 * cannot read the date.
 */
export function patchOfAnswer(
  photo: MediaMetadataDTO,
  draft: AnswerDraft,
  isDate: boolean,
  whenLabel: string,
): MediaMetadataPatchDTO | null {
  const when = draft.when.value.trim();
  const placeText = draft.place.value.trim();
  const caption = photo.caption?.trim() ?? "";
  // "The year of the ice storm" is no date for a computer, but it says a lot.
  const addedCaptions = [draft.story.trim(), when && !isDate ? `${whenLabel} ${when}` : ""].filter(
    (text) => text && !caption.includes(text),
  );
  const already = photoPeople(photo);
  const known = new Set(already.map(foldText));
  const others = listOfNames(draft.others).filter((name) => !known.has(foldText(name)));
  const named = draft.faces.filter(({ value }) => value.trim());
  const patch: MediaMetadataPatchDTO = {
    ...(when && isDate && { dateText: when }),
    ...(placeText && { placeText }),
    ...(others.length > 0 && { people: uniqueNames([...already, ...others]) }),
    ...(addedCaptions.length > 0 && { addedCaptions }),
    ...(named.length > 0 && {
      addedFaceRegions: named.map(({ region, value }) => ({ ...region, name: value.trim() })),
    }),
  };
  return Object.keys(patch).length > 0 ? patch : null;
}
