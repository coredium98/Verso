import { describe, expect, it } from "vitest";
import { VersoBridgeClient } from "../bridge/client";
import type { MediaMetadataBatchEventDTO } from "../types/domain";

describe("VersoBridgeClient real transport & push notification channels", () => {
  it("executes real preview transport state transitions and fans out native push events", async () => {
    const client = new VersoBridgeClient();

    const initial = await client.invoke("getSnapshot");
    expect(initial.isGloballyPaused).toBe(false);
    expect(initial.uiLanguage).toBe("fr");

    const paused = await client.invoke("setGlobalPause", { paused: true });
    expect(paused.isGloballyPaused).toBe(true);

    const switched = await client.invoke("setLanguage", { language: "en" });
    expect(switched.uiLanguage).toBe("en");

    const dragRes = await client.invoke("beginWindowDrag");
    expect(dragRes).toEqual({ ok: true });

    const zoomRes = await client.invoke("zoomWindow");
    expect(zoomRes).toEqual({ ok: true });

    const pushedPauseStates: boolean[] = [];
    const unsubSnap = client.subscribe((snap) => {
      pushedPauseStates.push(snap.isGloballyPaused);
    });

    const batches: MediaMetadataBatchEventDTO[] = [];
    const unsubBatch = client.onMediaBatch((evt) => {
      batches.push(evt);
    });

    const fullscreenStates: boolean[] = [];
    const unsubFs = client.onFullscreenChange((fs) => {
      fullscreenStates.push(fs);
    });

    window.__VERSO_PUSH_SNAPSHOT__?.({ ...switched, isGloballyPaused: false });
    window.__VERSO_PUSH_MEDIA_BATCH__?.({
      ruleID: "demo-rule-1",
      items: [],
      isComplete: true,
    });
    window.__VERSO_FULLSCREEN__?.(true);
    window.__VERSO_FULLSCREEN__?.(false);

    expect(pushedPauseStates).toEqual([false]);
    expect(batches).toHaveLength(1);
    expect(batches[0]?.isComplete).toBe(true);
    expect(fullscreenStates).toEqual([true, false]);

    unsubFs();
    unsubBatch();
    unsubSnap();
  });
});
