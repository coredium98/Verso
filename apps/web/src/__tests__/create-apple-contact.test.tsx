import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { splitInitialContactName } from "../components/CreateContactModal";
import { FaceTagModal } from "../components/FaceTagModal";
import { PeopleClusterBanner } from "../components/PeopleClusterBanner";
import { getCatalog } from "../i18n";
import { hasAppleServices } from "../utils/platform";
import { faceThumbUrl } from "../utils/thumbUrl";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive?.close();
});

const place = { x: 0.48, y: 0.35, width: 0.18, height: 0.22 };
const valueOf = (id: string) => screen.getByTestId<HTMLInputElement>(id).value;

async function open(file: string) {
  archive = await openArchive([file]);
  await archive.call("setGlobalPause", { paused: true });
  return archive.photo(file);
}

/** The window to name a face that was already found on the photo. */
async function openFaces() {
  const photo = await open("1995/lise.jpg");
  const face = { ...place, id: "face-1", name: "", source: "vision" };
  render(
    <FaceTagModal
      photo={{ ...photo, faceRegions: [face] }}
      knownPeople={[]}
      t={t}
      onClose={() => {}}
      onSave={async () => {}}
    />,
  );
  return photo;
}

function nameFace(name: string) {
  const input = screen.getByPlaceholderText(t.faceModalNamePlaceholder);
  fireEvent.change(input, { target: { value: name } });
}

/**
 * The engine of the tests never writes in the contacts of the computer: it refuses, as on Windows.
 * The window says so and stays open, and the name is not a contact.
 */
async function isRefused(name: string) {
  fireEvent.click(screen.getByTestId("create-contact-submit-btn"));
  await screen.findByText(/only available on macOS/);
  expect(screen.getByTestId("create-contact-modal")).toBeTruthy();
  expect(await archive.call("searchContacts", { query: name })).toEqual([]);
}

describe("a new contact for a face", () => {
  it("splits initial names cleanly into given and family names", () => {
    expect(splitInitialContactName("Lise Tremblay")).toEqual({
      givenName: "Lise",
      familyName: "Tremblay",
    });
    expect(splitInitialContactName("Papa")).toEqual({
      givenName: "Papa",
      familyName: "",
    });
    expect(splitInitialContactName("  Marie-Claude  De La Cour ")).toEqual({
      givenName: "Marie-Claude",
      familyName: "De La Cour",
    });
  });

  // Windows has no Apple Contacts, so nothing is offered there.
  describe.runIf(hasAppleServices())("where Apple Contacts exists", () => {
    it("is filled with the name and the face, and tells when it was refused", async () => {
      const photo = await openFaces();
      nameFace("Lise Tremblay");
      fireEvent.click(await screen.findByTestId("face-modal-create-contact-btn"));

      await screen.findByTestId("create-contact-modal");
      expect(valueOf("create-contact-given-input")).toBe("Lise");
      expect(valueOf("create-contact-family-input")).toBe("Tremblay");
      const portrait = screen.getByAltText<HTMLImageElement>("Lise");
      expect(portrait.src).toBe(faceThumbUrl(photo, place, 144));
      const nickname = screen.getByTestId("create-contact-nickname-input");
      fireEvent.change(nickname, { target: { value: "Tante Lise" } });

      await isRefused("Lise");
      // What was typed is still there, to try again.
      expect(valueOf("create-contact-nickname-input")).toBe("Tante Lise");
      expect(screen.queryByText(/Contact Apple « Lise Tremblay »/)).toBeNull();
    });

    it("is not offered for someone who already is a contact", async () => {
      await openFaces();
      const card = "BEGIN:VCARD\nVERSION:3.0\nFN:Lise Tremblay\nEND:VCARD\n";
      const file = await archive.writeText("contacts.vcf", card);
      await archive.host("useContactsFile", file);

      nameFace("Lise Trem");
      await screen.findByText("Lise Tremblay");
      expect(screen.getByTestId("face-modal-create-contact-btn")).toBeTruthy();
      nameFace("Lise Tremblay");
      await waitFor(() => expect(screen.queryByTestId("face-modal-create-contact-btn")).toBeNull());
    });

    it("is offered while an unknown face receives a name", async () => {
      const photo = await open("1995/oncle.jpg");
      const embedding = Array.from({ length: 512 }, (_, index) => (index === 0 ? 1 : 0));
      await archive.saveAnalysis("1995/oncle.jpg", {}, [{ ...place, embedding }]);
      render(
        <PeopleClusterBanner
          ruleID={archive.ruleID}
          relativeSubfolderPath={null}
          items={[photo]}
          streamingMetadata={false}
          knownPeopleNames={[]}
          t={t}
          onQuickLook={() => {}}
          onBatchApplied={() => {}}
          onError={(message) => {
            throw new Error(message);
          }}
        />,
      );
      fireEvent.click(await screen.findByText(t.peopleClusterWhoIsThis));
      const name = await screen.findByPlaceholderText(t.peopleClusterNamePlaceholder);
      fireEvent.focus(name);
      fireEvent.change(name, { target: { value: "Marc Gagnon" } });
      fireEvent.mouseDown(await screen.findByTestId("cluster-create-contact-btn"));

      await screen.findByTestId("create-contact-modal");
      expect(valueOf("create-contact-given-input")).toBe("Marc");
      expect(valueOf("create-contact-family-input")).toBe("Gagnon");
      expect(screen.getByAltText<HTMLImageElement>("Marc").src).toBe(
        faceThumbUrl(photo, place, 144),
      );
      await isRefused("Marc");
    });
  });
});
