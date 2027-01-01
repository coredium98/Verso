import { expect, it } from "vitest";
import { placeLines } from "../components/studio/PlaceResults";
import type { PlaceSuggestionDTO } from "../types/domain";

const place = (details: Partial<PlaceSuggestionDTO>): PlaceSuggestionDTO => ({
  id: "osm:1",
  label: "",
  city: "",
  state: "",
  country: "",
  latitude: 48.86,
  longitude: 2.33,
  source: "openstreetmap",
  ...details,
});

it("writes the whole place, so that two with the same name can be told apart", () => {
  const paris = { sublocation: "Musée du Louvre", city: "Paris" };
  const name = "Musée du Louvre";
  expect(placeLines(place({ ...paris, label: "Musée du Louvre, Rue de Rivoli, Paris" }))).toEqual([
    name,
    "Rue de Rivoli, Paris",
  ]);
  expect(placeLines(place({ ...paris, label: "Louvre (métro), Paris, France" }))).toEqual([
    name,
    "Louvre (métro), Paris, France",
  ]);
  expect(placeLines(place({ city: "Montréal", label: "Montréal, Québec, Canada" }))).toEqual([
    "Montréal",
    "Québec, Canada",
  ]);
  expect(placeLines(place({ city: "Magog", label: "Magog" }))).toEqual(["Magog", ""]);
});
