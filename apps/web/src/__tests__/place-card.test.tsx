import { useEffect } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PlaceCard } from "../components/studio/PlaceCard";
import { usePhotoDraft } from "../hooks/usePhotoDraft";
import type { PhotoSuggestions } from "../hooks/usePhotoSuggestions";
import { getCatalog } from "../i18n";
import type { EventPlaceDTO, MediaMetadataPatchDTO, PlaceChoiceDTO } from "../types/domain";
import { forgetAllDrafts } from "../utils/draftStorage";
import { placeOfPhoto } from "../utils/photoDraft";

const t = getCatalog("fr");

function place(city: string, details: Partial<PlaceChoiceDTO> = {}): PlaceChoiceDTO {
  const nothing = { gps: null, sublocation: null, state: null, country: null };
  return { ...nothing, city, photoCount: 1, ...details };
}

const PATHS = ["/archive/a.jpg"];
const patches: Array<MediaMetadataPatchDTO | null> = [];
const patch = () => patches.at(-1);

function Card({ eventPlace }: { eventPlace: EventPlaceDTO | null | undefined }) {
  const draft = usePhotoDraft("fr", PATHS);
  useEffect(() => {
    patches.push(draft.patch);
  }, [draft.patch]);
  const neighbor = { neighborPlace: placeOfPhoto(place("Gaspé")), neighborPlaceText: "Gaspé" };
  return (
    <PlaceCard
      draft={draft}
      suggestions={{ neighbor } as unknown as PhotoSuggestions}
      eventPlace={eventPlace}
      isMissing={true}
      language="fr"
      t={t}
    />
  );
}

function show(choices: PlaceChoiceDTO[], isSure = true, isConfirmed = true) {
  render(<Card eventPlace={{ isConfirmed, place: { choices, isSure, missing: [] } }} />);
}

afterEach(() => {
  cleanup();
  forgetAllDrafts();
});

it("prefers the place of the event to the one of the photo beside it", () => {
  const gps = { latitude: 45.2668, longitude: -72.1494 };
  show([place("Magog", { gps, sublocation: "Chalet" })]);
  screen.getByText(t.eventPlaceConfirmed, { exact: false });
  expect(screen.queryByTestId("neighbor-place-suggestion")).toBeNull();
  fireEvent.click(screen.getByText(t.suggestionVerifyAction));
  expect(patch()).toMatchObject({ gps, sublocation: "Chalet", city: "Magog" });
  expect(screen.queryByTestId("event-place-suggestion")).toBeNull();
});

it("shows every place of an event that has several, without choosing", () => {
  show([place("Magog"), place("Percé")], false);
  screen.getByText(t.eventPlacesDiffer);
  expect(patch()).toBeNull();
  fireEvent.click(screen.getByText("Percé · 1 photo(s)"));
  expect(patch()).toMatchObject({ city: "Percé" });
  expect(patch()).not.toHaveProperty("gps");
});

it("uses the photo beside only when the event says nothing", () => {
  const { rerender } = render(<Card eventPlace={undefined} />);
  expect(screen.queryByTestId("neighbor-place-suggestion")).toBeNull();
  rerender(<Card eventPlace={null} />);
  fireEvent.click(screen.getByText(t.suggestionVerifyAction));
  expect(patch()).toMatchObject({ city: "Gaspé" });
});
