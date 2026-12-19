import { afterEach, describe, expect, it } from "vitest";
import {
  type BridgeCommandMap,
  type BridgeCommandName,
  type BridgeTransport,
  VersoBridgeClient,
} from "../bridge/client";
import type { AppSnapshot, MediaMetadataBatchEventDTO } from "../types/domain";

describe("VersoBridgeClient IPC contract", () => {
  afterEach(() => {
    delete window.__TAURI_INTERNALS__;
    delete window.webkit;
  });

  it("routes typed commands through the transport and fans out pushed snapshots", async () => {
    const calls: Array<{ command: string; payload: unknown }> = [];
    const baseSnapshot: AppSnapshot = {
      version: "0.6.0",
      isGloballyPaused: false,
      launchAtLoginEnabled: false,
      showMenuBarExtra: true,
      uiLanguage: "fr",
      rules: [],
      recentActivity: [],
    };

    const fakeTransport: BridgeTransport = {
      async invoke<K extends BridgeCommandName>(
        command: K,
        payload?: BridgeCommandMap[K]["payload"],
      ): Promise<BridgeCommandMap[K]["result"]> {
        calls.push({ command, payload });
        if (command === "setGlobalPause") {
          const p = payload as BridgeCommandMap["setGlobalPause"]["payload"];
          return { ...baseSnapshot, isGloballyPaused: p.paused } as BridgeCommandMap[K]["result"];
        }
        return baseSnapshot as BridgeCommandMap[K]["result"];
      },
    };

    const client = new VersoBridgeClient(fakeTransport);
    const received: boolean[] = [];
    const unsub = client.subscribe((snap) => {
      received.push(snap.isGloballyPaused);
    });

    const updated = await client.invoke("setGlobalPause", { paused: true });
    expect(updated.isGloballyPaused).toBe(true);
    expect(calls).toEqual([{ command: "setGlobalPause", payload: { paused: true } }]);

    window.__VERSO_PUSH_SNAPSHOT__?.({ ...baseSnapshot, isGloballyPaused: true });
    expect(received).toEqual([true]);

    const batches: MediaMetadataBatchEventDTO[] = [];
    const unsubBatch = client.onMediaBatch((evt) => {
      batches.push(evt);
    });
    window.__VERSO_PUSH_MEDIA_BATCH__?.({
      ruleID: "r1",
      items: [],
      isComplete: true,
    });
    expect(batches).toHaveLength(1);
    expect(batches[0]?.isComplete).toBe(true);

    unsubBatch();
    unsub();
  });

  it("dispatches Tauri 2 requests through the unified verso_ipc command envelope", async () => {
    const tauriCalls: Array<{ cmd: string; args: Record<string, unknown> | undefined }> = [];
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args?: Record<string, unknown>) => {
        tauriCalls.push({ cmd, args });
        return { ok: true };
      },
    };

    const client = new VersoBridgeClient();
    const res = await client.invoke("setWindowTitle", { title: "Verso Windows" });
    expect(res).toEqual({ ok: true });
    expect(tauriCalls).toEqual([
      {
        cmd: "verso_ipc",
        args: {
          command: "setWindowTitle",
          payload: { title: "Verso Windows" },
        },
      },
    ]);
  });
});
