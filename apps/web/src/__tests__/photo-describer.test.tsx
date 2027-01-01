import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useMemo } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DescriberSettings } from "../components/DescriberSettings";
import { PhotoDescriber } from "../components/studio/PhotoDescriber";
import { usePhotoDraft } from "../hooks/usePhotoDraft";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { MediaMetadataDTO } from "../types/domain";
import { closeDrafts } from "../utils/draftStorage";
import { formatBytes } from "../utils/format";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  await closeDrafts();
  await archive.close();
});

function Panel({ photo }: { photo: MediaMetadataDTO }) {
  const paths = useMemo(() => [photo.filePath], [photo]);
  const items = useMemo(() => [photo], [photo]);
  const draft = usePhotoDraft("fr", paths, items);
  return <PhotoDescriber photo={photo} draft={draft} language="fr" t={t} onError={() => {}} />;
}

describe("the description of a photo", () => {
  it("asks before it downloads the model, and says where it comes from", async () => {
    archive = await openArchive(["a.jpg"]);
    const { sizeBytes, isAvailable, isInstalled } = await archive.call("getDescriberStatus", {});
    expect({ isAvailable, isInstalled }).toEqual({ isAvailable: true, isInstalled: false });
    render(<Panel photo={await archive.photo("a.jpg")} />);

    fireEvent.click(await screen.findByText(t.describerButton));
    const size = formatBytes(sizeBytes, "fr");
    expect(screen.getByText(fill(t.describerQuestionNote, { size }))).toBeTruthy();
    fireEvent.click(screen.getByText(t.cancelAction));
    expect(screen.queryByText(t.describerQuestion)).toBeNull();
    expect(new Set(archive.asked)).toEqual(new Set(["getDescriberStatus"]));
  });

  it("offers the model in the settings, and nothing to remove before it is there", async () => {
    archive = await openArchive([]);
    render(<DescriberSettings t={t} language="fr" />);
    await waitFor(() => expect(screen.getByText(t.describerDownload)).toBeTruthy());
    expect(screen.queryByText(t.describerRemove)).toBeNull();
    expect(screen.queryByText(t.describerStop)).toBeNull();
  });
});
