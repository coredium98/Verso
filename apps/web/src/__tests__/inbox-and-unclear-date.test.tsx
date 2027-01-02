import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { InboxTriageDialog } from "../components/InboxTriageDialog";
import { DateField } from "../components/studio/DateField";
import { useReadDate } from "../hooks/useReadDate";
import { enCatalog as t } from "../i18n/en";
import { openArchive, type Archive } from "./archive";

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive?.close();
});

it("files left at the top of a folder are not asked about again", async () => {
  archive = await openArchive(["Lake/Lake-1.jpg", "Rome.jpg"]);
  const { ruleID } = archive;
  const preview = await versoBridge.invoke("previewRootInbox", { ruleID });
  const counts = async () => {
    const [rule] = (await versoBridge.invoke("getSnapshot")).rules;
    return [rule.rootInboxCount, rule.rootStayingCount];
  };
  expect(await counts()).toEqual([1, 0]);

  let isDone = false;
  const ignore = () => Promise.resolve();
  render(
    <InboxTriageDialog
      preview={preview}
      t={t}
      onAddIgnoredPrefix={ignore}
      onRemoveIgnoredPrefix={ignore}
      onCancel={() => undefined}
      onConfirm={(decisions) => {
        void versoBridge
          .invoke("applyRootInboxRouting", { ruleID, decisions })
          .then(() => (isDone = true));
      }}
    />,
  );
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "skip" } });
  screen.getByLabelText(t.inboxRememberStayLabel);
  fireEvent.click(screen.getByRole("button", { name: t.inboxSaveChoice }));
  await waitFor(() => expect(isDone).toBe(true));
  expect(await counts()).toEqual([0, 1]);
  expect(await archive.names()).toContain("Rome.jpg");
});

it("a date with two readings offers both", async () => {
  archive = await openArchive([]);
  function Field() {
    const [date, setDate] = useState("5 7 94");
    return <DateField date={date} typedDate={useReadDate(date, "en")} onChange={setDate} t={t} />;
  }
  await archive.call("setLanguage", { language: "en" });
  render(<Field />);
  await screen.findByRole("button", { name: "July 5, 1994" });
  fireEvent.click(screen.getByRole("button", { name: "May 7, 1994" }));
  await screen.findByText("✓ May 7, 1994");
  expect(screen.queryByText(t.studioWhichDate)).toBeNull();
});
