import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FamilyDialog } from "../components/family/FamilyDialog";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type {
  AnsweredPhotoDTO,
  ApplyMetadataBatchResultDTO,
  MediaMetadataDTO,
} from "../types/domain";
import { draftOfAnswer, patchOfAnswer } from "../utils/familyAnswers";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive | undefined;

afterEach(async () => {
  cleanup();
  await archive?.close();
  archive = undefined;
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
const patchFor = (answer: AnsweredPhotoDTO, known: string[] = [], isDate = true) =>
  patchOfAnswer(answer.photo, draftOfAnswer(answer, known, "fr"), isDate, "Quand :");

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
      dateText: "été 1962",
      placeText: "Percé, Québec",
      addedCaptions: ["Au bord de l'eau."],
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
      addedCaptions: ["Il pleuvait."],
    });
  });

  it("keeps a date that is not one among the words of the story", () => {
    const patch = patchFor(answered({ when: "l'année du verglas" }), [], false);
    expect(patch).toEqual({ addedCaptions: ["Quand : l'année du verglas"] });
  });
});

interface DialogProps {
  filePaths: string[];
  onSaved?: (result: ApplyMetadataBatchResultDTO) => void;
  onClose?: () => void;
}

function Dialog({ filePaths, onSaved = () => {}, onClose = () => {} }: DialogProps) {
  return (
    <FamilyDialog
      filePaths={filePaths}
      knownPeople={[]}
      language="fr"
      t={t}
      onCreated={() => undefined}
      onSaved={onSaved}
      onClose={onClose}
    />
  );
}

/** Only their number counts: these photos are never opened. */
const some = (count: number) => Array.from({ length: count }, (_, index) => `${index}.jpg`);

/** The files of the photos about which the family is asked. */
const files = ["Lac/a.jpg", "Lac/b.jpg", "Lac/c.jpg"];

describe("FamilyDialog", () => {
  it("counts the photos and the parts of a questionnaire", () => {
    const { rerender } = render(<Dialog filePaths={some(501)} />);
    const create = screen.getByText<HTMLButtonElement>(t.familyCreate);
    expect(create.disabled).toBe(true);
    rerender(<Dialog filePaths={some(51)} />);
    expect(create.disabled).toBe(false);
    expect(screen.getByText(fill(t.familyParts, { count: 2, most: 50 }))).toBeTruthy();
  });

  it("reads a pasted text, lets the person correct it, and saves it as one action", async () => {
    archive = await openArchive(files);
    const { call, host, root, photo: photoOf } = archive;
    await call("setGlobalPause", { paused: true });
    const face = { x: 0.3, y: 0.4, width: 0.2, height: 0.2, embedding: [1] };
    await archive.saveAnalysis("Lac/b.jpg", {}, [face]);
    await archive.write("Lac/a.jpg", { caption: "Au lac." });
    const filePaths = await archive.pathsOf(files);
    await host("writeQuestionnaire", { filePaths, page: true, folder: root });
    const [{ code }] = await call("getQuestionnaires", {});
    // The answers about this photo have nowhere to go.
    await archive.removeFile("Lac/c.jpg");

    const saved: ApplyMetadataBatchResultDTO[] = [];
    let closedCount = 0;
    render(
      <Dialog
        filePaths={filePaths}
        onSaved={(result) => saved.push(result)}
        onClose={() => {
          closedCount += 1;
        }}
      />,
    );
    expect(await screen.findByText(new RegExp(code))).toBeTruthy();

    const text = [
      "Réponses de : Zoé",
      "Photo 1",
      "Quand : 1962",
      "Où : Percé, Québec",
      "Photo 2",
      "Visage 1 : Rose",
      "Histoire : Noël.",
      "Photo 3",
      "Quand : 1964",
      `Code : ${code}`,
    ].join("\n");
    const pasted = screen.getByLabelText<HTMLTextAreaElement>(t.familyPaste);
    const read = screen.getByText<HTMLButtonElement>(t.familyReadText);
    // Without a text, the app would ask for a file in a window of the system.
    expect(read.disabled).toBe(true);
    fireEvent.change(pasted, { target: { value: text } });
    expect(pasted.value).toBe(text);
    fireEvent.click(read);

    await screen.findByText(fill(t.familyAnswersOf, { name: "Zoé" }));
    expect(screen.getByText(fill(t.familyMissing, { count: 1 }))).toBeTruthy();
    const [when] = screen.getAllByLabelText<HTMLInputElement>(t.familyWhen);
    expect(when.value).toBe("1962");
    fireEvent.change(when, { target: { value: "vers 1963" } });
    // Escape asks before the corrections are lost.
    fireEvent.keyDown(when, { key: "Escape" });
    expect(closedCount).toBe(0);
    fireEvent.click(screen.getByText(t.keepEditingAction));
    expect(screen.queryByText(t.discardChangesTitle)).toBeNull();
    expect((await photoOf("Lac/a.jpg")).captureDateRaw ?? null).toBeNull();

    await screen.findByText("Vers 1963");
    const save = screen.getByText<HTMLButtonElement>(fill(t.familySave, { count: 2 }));
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ updatedCount: 2, failedCount: 0 });
    const first = await photoOf("Lac/a.jpg");
    expect(first).toMatchObject({
      captureDateRaw: "1963:01:01 12:00:00",
      caption: "Au lac.\nVers 1963",
      city: "Percé",
      country: "Canada",
    });
    const second = await photoOf("Lac/b.jpg");
    expect(second.caption).toBe("Noël.");
    expect(second.faceRegions).toMatchObject([{ name: "Rose" }]);

    // One undo takes back the answers of both photos.
    await call("undoMetadataBatch", {});
    expect((await photoOf("Lac/a.jpg")).captureDateRaw ?? null).toBeNull();
    const { caption, faceRegions } = await photoOf("Lac/b.jpg");
    expect([caption ?? null, faceRegions ?? []]).toEqual([null, []]);
  });
});
