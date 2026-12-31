import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useSharedPlaces } from "../hooks/useSharedPlaces";
import { openArchive, type Archive } from "./archive";

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive.close();
});

it("keeps the place of the same photos while the engine looks at them again", async () => {
  archive = await openArchive(["a.jpg", "b.jpg"]);
  await archive.write("a.jpg", { city: "Percé" });
  const paths = await archive.pathsOf(["a.jpg", "b.jpg"]);
  const answers: Array<string | undefined> = [];
  const { rerender } = renderHook(
    ({ groups }) => {
      const places = useSharedPlaces(groups);
      answers.push(places ? (places[0]?.choices[0]?.city ?? "none") : undefined);
    },
    { initialProps: { groups: [paths] } },
  );
  await waitFor(() => expect(answers.at(-1)).toBe("Percé"));

  // The photos were read again: the list is new, and its photos are the same.
  answers.length = 0;
  await archive.write("a.jpg", { city: "Gaspé" });
  rerender({ groups: [[...paths]] });
  await waitFor(() => expect(answers.at(-1)).toBe("Gaspé"));
  expect(answers).not.toContain(undefined);

  // Other photos never show the place of the previous ones.
  rerender({ groups: [paths.slice(1)] });
  expect(answers.at(-1)).toBeUndefined();
  await waitFor(() => expect(answers.at(-1)).toBe("none"));
});
