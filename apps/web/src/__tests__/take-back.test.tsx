import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { App } from "../App";
import { versoBridge } from "../bridge/client";
import { InboxTriageDialog } from "../components/InboxTriageDialog";
import { PersonYearsDialog } from "../components/PersonYearsDialog";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot, RootInboxPreviewDTO } from "../types/domain";
import { closeDrafts } from "../utils/draftStorage";
import { saveLayout } from "../utils/layoutStorage";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");
let archive: Archive;

beforeEach(() => {
  window.localStorage.clear();
  // The test browser gives no size to the grid, which then draws no photo.
  saveLayout("viewMode", "gallery");
});

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await closeDrafts();
  window.localStorage.clear();
  await archive?.close();
});

async function openApp(files: string[]) {
  archive = await openArchive(files);
  await archive.call("setPreferences", { checksForUpdates: false });
}

const showApp = async () => {
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "Archive" });
};

const openTab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));

const dismissedCount = async () =>
  (await archive.call("getAIIndexStats", {})).dismissedSuggestionCount;

const runCommand: RunCommand = async (command, payload) =>
  (await versoBridge.invoke(command, payload)) as AppSnapshot;

it("a refused suggestion can be taken back from the message that says it is noted", async () => {
  await openApp(["1978/a.jpg"]);
  await archive.call("dismissAISuggestions", { keys: ["before the app opens"] });
  await showApp();
  // What was refused another day is not told again.
  await screen.findByRole("button", { name: t.undoStepAnswer });
  expect(screen.queryByText(t.answerKeptNotice)).toBeNull();

  await versoBridge.invoke("dismissAISuggestions", { keys: ["printed_date:a"] });
  const notice = await screen.findByText(t.answerKeptNotice);
  expect(await dismissedCount()).toBe(2);
  fireEvent.click(within(notice.parentElement as HTMLElement).getByText(t.undoRenameAction));
  await waitFor(async () => expect(await dismissedCount()).toBe(1));
  await waitFor(() => expect(screen.queryByText(t.answerKeptNotice)).toBeNull());
});

it("an erased date and an erased place leave the photo, and one undo brings each back", async () => {
  await openApp(["a.jpg"]);
  await archive.write("a.jpg", { dateText: "25 décembre 1978", city: "Paris" });
  const details = async () => {
    const { captureDateRaw, city } = await archive.photo("a.jpg");
    return [captureDateRaw ?? "", city ?? ""];
  };
  await showApp();
  openTab(t.tabVersoStudio);
  const image = (await screen.findAllByAltText("a.jpg"))[0];
  fireEvent.click(image.closest("button") ?? image);
  // The large view shows what the photo says.
  fireEvent.keyDown(window, { key: " ", code: "Space" });
  const erase = async (testID: string) => {
    const field = await screen.findByTestId<HTMLInputElement>(testID);
    await waitFor(() => expect(field.value).not.toBe(""));
    field.focus();
    fireEvent.change(field, { target: { value: "" } });
    field.blur();
  };
  await erase("loupe-date-input");
  await waitFor(async () => expect(await details()).toEqual(["", "Paris"]));
  await erase("loupe-place-input");
  await waitFor(async () => expect(await details()).toEqual(["", ""]));
  await archive.call("undoLatestAction", {});
  expect(await details()).toEqual(["", "Paris"]);
  await archive.call("undoLatestAction", {});
  expect(await details()).toEqual(["1978:12:25 12:00:00", "Paris"]);
});

it("an impossible year stays on the screen with what to write, and another contact corrects it", async () => {
  archive = await openArchive(["a.jpg"]);
  await archive.write("a.jpg", { people: ["Maman"] });
  const cards = ["Louise Roy:1932-08-09", "Louise Tremblay:1941-01-02"].map((card) => {
    const [name, birthday] = card.split(":");
    return `BEGIN:VCARD\nVERSION:3.0\nFN:${name}\nBDAY:${birthday}\nEND:VCARD\n`;
  });
  await archive.host("useContactsFile", await archive.writeText("contacts.vcf", cards.join("")));
  const errors: string[] = [];
  render(
    <PersonYearsDialog
      name="Maman"
      t={t}
      runCommand={runCommand}
      onError={(message) => errors.push(message)}
      onClose={() => {}}
    />,
  );
  const label = fill(t.birthYearLabel, { name: "Maman" });
  const year = () => screen.getByLabelText<HTMLInputElement>(label);
  await screen.findByLabelText(label);
  fireEvent.change(year(), { target: { value: "193" } });
  fireEvent.blur(year());
  await screen.findByText(
    fill(t.writeYearHint, { first: "1800", last: String(new Date().getFullYear()) }),
  );
  expect(year().value).toBe("193");
  fireEvent.change(year(), { target: { value: "" } });

  const choose = async (contact: string) => {
    fireEvent.click(screen.getByText(t.birthsChooseContact));
    fireEvent.change(screen.getByPlaceholderText(t.peopleClusterNamePlaceholder), {
      target: { value: contact },
    });
    fireEvent.click(screen.getByText(t.birthsUseContact));
    await screen.findByText(fill(t.knownAsContact, { contact }));
  };
  await choose("Louise Roy");
  await waitFor(() => expect(year().value).toBe("1932"));
  // It was the wrong Louise.
  await choose("Louise Tremblay");
  await waitFor(() => expect(year().value).toBe("1941"));
  expect(errors).toEqual([]);
});

it("the choices for new photos stay when a word of their names is ignored", async () => {
  archive = await openArchive(["Lake/1.jpg", "Rome.jpg", "scan_Paris.jpg"]);
  const { ruleID } = archive;
  const first = await versoBridge.invoke("previewRootInbox", { ruleID });
  function Inbox() {
    const [preview, setPreview] = useState<RootInboxPreviewDTO>(first);
    return (
      <InboxTriageDialog
        preview={preview}
        t={t}
        onAddIgnoredPrefix={async (prefix) =>
          setPreview(await versoBridge.invoke("addIgnoredRootPrefix", { ruleID, prefix }))
        }
        onRemoveIgnoredPrefix={() => Promise.resolve()}
        onCancel={() => {}}
        onConfirm={() => {}}
      />
    );
  }
  render(<Inbox />);
  const name = screen.getByDisplayValue("Rome");
  fireEvent.change(name, { target: { value: "Voyage en Italie" } });
  const word = screen.getByPlaceholderText(t.inboxCustomPrefixPlaceholder);
  fireEvent.change(word, { target: { value: "scan_" } });
  fireEvent.click(screen.getByText(t.inboxAddPrefixAction));
  await screen.findByDisplayValue("Paris");
  expect(screen.getByDisplayValue("Voyage en Italie")).toBeTruthy();
});

it("a place where new photos go by themselves shows in the settings, and can be forgotten", async () => {
  await openApp(["Lake/1.jpg", "Rome.jpg"]);
  await archive.call("applyRootInboxRouting", {
    ruleID: archive.ruleID,
    decisions: [
      {
        normalizedKeyword: "rome",
        filenames: ["Rome.jpg"],
        mode: "createAndMove",
        targetSubfolder: "Italie",
        rememberRoute: true,
      },
    ],
  });
  await showApp();
  openTab(t.tabOrganization);
  fireEvent.click(await screen.findByText(t.sectionModeAndBatch, { exact: false }));
  const list = await screen.findByTestId("remembered-folders");
  expect(list.textContent).toContain("Italie");
  fireEvent.click(within(list).getByText(t.forgetFolderAction));
  await waitFor(() => expect(screen.queryByTestId("remembered-folders")).toBeNull());
  expect((await archive.call("getSnapshot", {})).rules[0].rememberedFolders).toEqual({});
});

it("the page follows the name of a person that an undo brings back", async () => {
  await openApp(["a.jpg"]);
  await archive.write("a.jpg", { people: ["Rose"] });
  await showApp();
  fireEvent.click(await screen.findByRole("button", { name: /Rose/ }));
  fireEvent.click(await screen.findByText(t.changeNameEverywhereAction));
  fireEvent.change(screen.getByLabelText(t.rightNameLabel), { target: { value: "Julie" } });
  fireEvent.click(screen.getByText(t.changeNameAction));
  const shown = () => screen.getByTestId("overview-drilldown-studio").previousSibling?.textContent;
  await waitFor(() => expect(shown()).toContain("Julie"));
  fireEvent.click(await screen.findByRole("button", { name: t.undoStepDetails }));
  await waitFor(() => expect(shown()).toContain("Rose"));
  await waitFor(() => expect(shown()).toContain(fill(t.photoCountLabel, { count: 1 })));
});
