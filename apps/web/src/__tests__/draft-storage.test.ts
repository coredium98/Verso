import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  carryDraft,
  closeDrafts,
  forgetDraft,
  reloadDrafts,
  typeFields,
  useTypedFields,
} from "../utils/draftStorage";
import { usePhotoDraft } from "../hooks/usePhotoDraft";
import { openArchive, type Archive } from "./archive";

let archive: Archive;
beforeEach(async () => {
  archive = await openArchive(["Lac/a.jpg", "Lac/b.jpg"]);
});
afterEach(async () => {
  await closeDrafts();
  window.localStorage.clear();
  await archive.close();
});

const typedFor = (paths: string[]) => renderHook(() => useTypedFields(paths)).result.current;
const kept = () => archive.call("getDrafts", {});

it("keeps what is typed in the core, and follows a renamed photo", async () => {
  const [a, b] = await archive.pathsOf(["Lac/a.jpg", "Lac/b.jpg"]);
  // Each letter is typed before the core kept the one before.
  for (const date of ["1", "19", "197", "1978"]) typeFields([a], { date });
  typeFields([b], { caption: "Au lac" });
  await waitFor(async () => expect(await kept()).toHaveLength(2));
  expect((await kept()).map((draft) => draft.fields)).toEqual([
    { date: "1978" },
    { caption: "Au lac" },
  ]);

  await archive.call("renamePhoto", { filePath: a, name: "Chalet" });
  await act(reloadDrafts);
  const [renamed] = await archive.pathsOf(["Lac/Chalet.jpg"]);
  expect([typedFor([renamed]), typedFor([a])]).toEqual([{ date: "1978" }, {}]);

  act(() => carryDraft([renamed], [renamed, b]));
  act(() => forgetDraft([b], { caption: "What was saved before the person typed again" }));
  expect([typedFor([b, renamed]), typedFor([b])]).toEqual([
    { date: "1978" },
    { caption: "Au lac" },
  ]);
  act(() => forgetDraft([b], { caption: "Au lac" }));
  await waitFor(async () => expect(await kept()).toHaveLength(1));
});

it("keeps the text of two photos together when one of them is renamed", async () => {
  const paths = await archive.pathsOf(["Lac/a.jpg", "Lac/b.jpg"]);
  const [a, b] = paths;
  const folder = { ruleID: archive.ruleID, includeMetadata: true };
  const form = renderHook((props: Parameters<typeof usePhotoDraft>) => usePhotoDraft(...props), {
    initialProps: ["fr", paths, await archive.call("listFolderMedia", folder)],
  });
  act(() => form.result.current.setCaption("Au lac"));
  await archive.call("renamePhoto", { filePath: a, name: "Chalet" });
  // The renamed photo first leaves the selection.
  form.rerender(["fr", [b], await archive.call("listFolderMedia", folder)]);
  await act(reloadDrafts);
  const [renamed] = await archive.pathsOf(["Lac/Chalet.jpg"]);
  expect([typedFor([renamed, b]), typedFor([b])]).toEqual([{ caption: "Au lac" }, {}]);
});

it("keeps what is typed while the texts are read again", async () => {
  const [a] = await archive.pathsOf(["Lac/a.jpg"]);
  typeFields([a], { date: "1978" });
  await waitFor(async () => expect(await kept()).toHaveLength(1));
  let answer = () => {};
  archive.delay("getDrafts", new Promise((resolve) => (answer = resolve)));
  const reading = reloadDrafts();
  await waitFor(() => expect(archive.asked).toContain("getDrafts"));
  await new Promise((resolve) => setTimeout(resolve, 200));
  // The core keeps this text before the answer about the old one comes.
  typeFields([a], { date: "1978", caption: "Au lac" });
  await waitFor(async () =>
    expect((await kept())[0].fields).toEqual({ date: "1978", caption: "Au lac" }),
  );
  answer();
  await act(() => reading);
  expect(typedFor([a])).toEqual({ date: "1978", caption: "Au lac" });
});

it("gives to the core the texts that an earlier version kept in the page", async () => {
  const [a] = await archive.pathsOf(["Lac/a.jpg"]);
  const old = [{ paths: [a], fields: { people: "Rose" }, at: "2026-01-01T00:00:00.000Z" }];
  window.localStorage.setItem("verso.photoDrafts", JSON.stringify(old));
  await act(reloadDrafts);
  expect(typedFor([a])).toEqual({ people: "Rose" });
  expect(await kept()).toHaveLength(1);
  expect(window.localStorage.getItem("verso.photoDrafts")).toBeNull();
});

it("leaves a text with its group when one photo of it is clicked", async () => {
  const paths = await archive.pathsOf(["Lac/a.jpg", "Lac/b.jpg"]);
  const folder = { ruleID: archive.ruleID, includeMetadata: true };
  const items = await archive.call("listFolderMedia", folder);
  const form = renderHook((props: Parameters<typeof usePhotoDraft>) => usePhotoDraft(...props), {
    initialProps: ["fr", paths, items],
  });
  act(() => form.result.current.setCaption("Chez grand-papa"));
  form.rerender(["fr", [paths[0]], items]);
  expect([typedFor([paths[0]]), typedFor(paths)]).toEqual([{}, { caption: "Chez grand-papa" }]);
});
