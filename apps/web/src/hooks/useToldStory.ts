import { useState } from "react";
import { versoBridge } from "../bridge/client";
import type { CurrentDetails, FieldSummary } from "../components/studio/currentDetails";
import type { DraftPlaceDTO } from "../types/domain";
import { draftPlaceLabel, splitNames } from "../utils/photoDraft";
import type { PhotoDraft } from "./usePhotoDraft";

/** What a story says about details that the photo already had: the person decides. */
interface StoryChoices {
  story: string;
  /** The form as it was, once the story completed the caption of the photo. */
  caption: { typed: string } | null;
  date: string | null;
  place: DraftPlaceDTO | null;
}

const only = (field: FieldSummary) => (field.status === "value" ? field.display : "");

/** Sorts a spoken story into the form: what the photo does not say yet, and never more. */
export function useToldStory(draft: PhotoDraft, details: CurrentDetails, knownPeople: string[]) {
  const [choices, setChoices] = useState<StoryChoices | null>(null);

  const fill = async (transcript: string) => {
    const people = splitNames(draft.people || only(details.people));
    const caption = draft.caption.trim() || only(details.story);
    const story = await versoBridge.invoke("readStory", {
      text: transcript,
      knownPeople,
      photo: { people, caption },
    });
    if (!story.storyText) return;
    const next: StoryChoices = { story: story.storyText, caption: null, date: null, place: null };

    draft.setCaption(story.completedCaption ?? story.storyText);
    if (story.completedCaption) next.caption = { typed: draft.caption };
    if (story.dateText && !draft.date.trim()) {
      if (details.date.status === "missing") draft.setDate(story.dateText);
      else if (story.dateText !== only(details.date)) next.date = story.dateText;
    }
    const query = story.place?.label ?? story.placeText;
    if (query && !draftPlaceLabel(draft.place)) {
      const place = { query, chosen: story.place };
      if (details.place.status === "missing") draft.setPlace(place);
      else if (draftPlaceLabel(place) !== only(details.place)) next.place = place;
    }
    // Different people in each photo stay there: one list would replace them all.
    if (story.people.length > people.length && details.people.status !== "mixed") {
      draft.setPeople(story.people.join(", "));
    }
    setChoices(next);
  };

  const settle = (field: "caption" | "date" | "place") =>
    setChoices((current) => current && { ...current, [field]: null });

  // Once the form is saved or emptied, there is nothing left to decide.
  const left = draft.isEmpty ? null : choices;
  return {
    fill,
    settle,
    choices: left,
    /** Nothing is written before the last answer. */
    isAsking: Boolean(left && (left.caption ?? left.date ?? left.place)),
  };
}
