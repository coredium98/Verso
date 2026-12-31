import { waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { VersoBridgeClient } from "../bridge/client";
import type { AppSnapshot, MediaMetadataBatchEventDTO } from "../types/domain";
import { openArchive, type Archive } from "./archive";

let archive: Archive | undefined;

afterEach(async () => {
  await archive?.close();
  archive = undefined;
});

describe("the bridge between the interface and the engine", () => {
  it("invents nothing when the page is outside the app", async () => {
    await expect(new VersoBridgeClient().invoke("getSnapshot")).rejects.toThrow("inside the Verso");
  });

  it("carries the answers of the engine, and its errors", async () => {
    archive = await openArchive(["1978/a.jpg"]);
    const client = new VersoBridgeClient();
    expect((await client.invoke("getSnapshot")).isGloballyPaused).toBe(false);
    expect((await client.invoke("setGlobalPause", { paused: true })).isGloballyPaused).toBe(true);
    expect((await client.invoke("setLanguage", { language: "en" })).uiLanguage).toBe("en");
    // The engine kept both.
    expect(await archive.call("getSnapshot", {})).toMatchObject({
      isGloballyPaused: true,
      uiLanguage: "en",
    });
    const broken = client.invoke("setMasterFilesLocked", { locked: "yes" as unknown as boolean });
    await expect(broken).rejects.toThrow();
  });

  it("tells every listener what the engine sends, until it stops listening", async () => {
    archive = await openArchive(["1978/a.jpg"]);
    const client = new VersoBridgeClient();
    const snapshots: AppSnapshot[] = [];
    const batches: MediaMetadataBatchEventDTO[] = [];
    const stops = [
      client.subscribe((snapshot) => snapshots.push(snapshot)),
      client.onMediaBatch((batch) => batches.push(batch)),
    ];
    await archive.addFile("1978/b.jpg");
    await archive.lookAgain();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.rules[0]?.id).toBe(archive.ruleID);

    await client.invoke("listFolderMedia", { ruleID: archive.ruleID, fastOnly: true });
    await waitFor(() => expect(batches.at(-1)?.isComplete).toBe(true));
    const received = batches.flatMap((batch) => batch.items.map((item) => item.filename));
    expect(received.sort()).toEqual(["a.jpg", "b.jpg"]);

    for (const stop of stops) stop();
    await archive.lookAgain();
    expect(snapshots).toHaveLength(1);
  });
});
