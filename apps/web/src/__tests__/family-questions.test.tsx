import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FamilyDialog } from "../components/family/FamilyDialog";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AnsweredPhotoDTO, MediaMetadataDTO, MediaMetadataPatchDTO } from "../types/domain";
import { draftOfAnswer, patchOfAnswer } from "../utils/familyAnswers";

const t = getCatalog("fr");

afterEach(() => {
  cleanup();
  delete window.webkit;
});

const region = { id: "f1", name: "", x: 0.1, y: 0.2, width: 0.1, height: 0.1, source: "model" };
const photo: MediaMetadataDTO = {
  filePath: "/archive/a.jpg",
  filename: "a.jpg",
  mediaKind: "photo",
  fileSizeBytes: 1000,
  modifiedAtUnixMs: 1,
  isCloudEvicted: false,
  metadataLoaded: true,
};
const answered = (extra: Partial<AnsweredPhotoDTO> = {}): AnsweredPhotoDTO => ({
  number: 1,
  photo,
  faces: [],
  others: "",
  when: "",
  place: "",
  story: "",
  ...extra,
});
const patchFor = (answer: AnsweredPhotoDTO, known: string[] = []) =>
  patchOfAnswer(answer.photo, draftOfAnswer(answer, known, "fr"), "fr", "Quand :");

describe("answers of the family", () => {
  it("writes everything in a photo that says nothing yet", () => {
    const patch = patchFor(
      answered({
        faces: [
          { ...region, name: "paul cote" },
          { ...region, id: "f2", x: 0.7 },
        ],
        others: "Léo, Anne et Jean",
        when: "été 1962",
        place: "Percé, Québec",
        story: "Au bord de l'eau.",
      }),
      ["Paul Côté"],
    );
    expect(patch).toMatchObject({
      addedFaceRegions: [{ id: "f1", name: "Paul Côté" }],
      people: ["Léo", "Anne", "Jean"],
      exifDateString: "1962:07:01 12:00:00",
      city: "Percé",
      country: "Canada",
      caption: "Au bord de l'eau.\nÉté 1962",
    });
  });

  it("replaces nothing by itself, and adds nothing twice", () => {
    const known: MediaMetadataDTO = {
      ...photo,
      captureDateRaw: "1965:01:01 12:00:00",
      city: "Gaspé",
      caption: "Au lac.",
      people: ["Léo"],
      faceRegions: [{ ...region, name: "Paul" }],
    };
    const answer = answered({
      photo: known,
      faces: [{ ...region, name: "Pierre" }],
      others: "léo",
      when: "1962",
      place: "Percé",
      story: "Au lac.",
    });
    expect(patchFor(answer)).toBeNull();
    expect(patchFor({ ...answer, others: "Zoé", story: "Il pleuvait." })).toEqual({
      people: ["Léo", "Paul", "Zoé"],
      caption: "Au lac.\nIl pleuvait.",
    });
  });

  it("keeps a date that is not one, and a place that it does not know", () => {
    const patch = patchFor(answered({ when: "l'année du verglas", place: "chez mamie" }));
    expect(patch).toEqual({
      caption: "Quand : l'année du verglas",
      sublocation: "chez mamie",
    });
  });
});

describe("FamilyDialog", () => {
  it("reads a pasted text, lets the person correct it, and saves it as one action", async () => {
    const edits: Array<{ patch: MediaMetadataPatchDTO; undoGroupID?: string }> = [];
    let source: unknown;
    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const { command, payload } = raw as { command: string; payload: never };
            if (command === "readQuestionnaire") source = payload;
            if (command === "applyMetadataBatch") edits.push(payload);
            const second = { ...photo, filePath: "/archive/b.jpg", filename: "b.jpg" };
            const answers: Record<string, unknown> = {
              getQuestionnaires: [
                { code: "K7Q", createdAt: "2026-12-28T10:00:00Z", photoCount: 2 },
              ],
              readQuestionnaire: {
                code: "K7Q",
                from: "Zoé",
                missingCount: 1,
                photos: [
                  answered({ when: "1962" }),
                  answered({ number: 2, photo: second, story: "Noël." }),
                ],
              },
              applyMetadataBatch: { updatedCount: 1, failedCount: 0, canUndoMetadata: true },
              searchContacts: [],
            };
            return JSON.stringify({ ok: true, data: answers[command] });
          },
        },
      },
    };
    let savedCount = 0;
    let closedCount = 0;
    const dialog = (photoCount: number) => (
      <FamilyDialog
        filePaths={Array.from({ length: photoCount }, (_, index) => `/archive/${index}.jpg`)}
        knownPeople={[]}
        language="fr"
        t={t}
        onCreated={() => undefined}
        onSaved={(result) => {
          savedCount = result.updatedCount;
        }}
        onClose={() => {
          closedCount += 1;
        }}
      />
    );
    const { rerender } = render(dialog(501));
    const create = screen.getByText<HTMLButtonElement>(t.familyCreate);
    expect(create.disabled).toBe(true);
    rerender(dialog(51));
    expect(create.disabled).toBe(false);
    expect(screen.getByText(fill(t.familyParts, { count: 2, most: 50 }))).toBeTruthy();
    expect(await screen.findByText(/K7Q/)).toBeTruthy();

    const text = "Photo 1\nQuand : 1962\nCode : K7Q";
    fireEvent.change(screen.getByLabelText(t.familyPaste), { target: { value: text } });
    fireEvent.click(screen.getByText(t.familyReadText));
    await screen.findByText(fill(t.familyAnswersOf, { name: "Zoé" }));
    expect(source).toEqual({ text });
    const [when] = screen.getAllByLabelText(t.familyWhen);
    fireEvent.change(when, { target: { value: "1963" } });
    // Escape asks before the corrections are lost.
    fireEvent.keyDown(when, { key: "Escape" });
    expect(closedCount).toBe(0);
    fireEvent.click(screen.getByText(t.keepEditingAction));
    expect(screen.queryByText(t.discardChangesTitle)).toBeNull();
    fireEvent.click(screen.getByText(fill(t.familySave, { count: 2 })));
    await expect.poll(() => savedCount).toBe(2);
    expect(edits.map(({ patch }) => patch)).toEqual([
      { exifDateString: "1963:01:01 12:00:00", iptcDateString: "19630101" },
      { caption: "Noël." },
    ]);
    expect(new Set(edits.map(({ undoGroupID }) => undoGroupID)).size).toBe(1);
  });
});
