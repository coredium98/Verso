import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useAnswer } from "../hooks/useAnswer";
import { openArchive, type Archive } from "./archive";

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive.close();
});

it("keeps the last answer while the engine reads the same photos again", async () => {
  archive = await openArchive(["a.jpg", "b.jpg"]);
  await archive.write("a.jpg", { city: "Percé" });
  const paths = await archive.pathsOf(["a.jpg", "b.jpg"]);
  const answers: Array<string | undefined> = [];
  const { rerender } = renderHook(
    ({ groups }) => {
      const { answer } = useAnswer("findSharedDetails", { groups }, { change: groups });
      answers.push(answer ? (answer[0].place?.choices[0].city ?? "none") : undefined);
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
