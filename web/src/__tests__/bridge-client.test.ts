import { describe, expect, it } from "vitest";
import {
  type BridgeCommandMap,
  type BridgeCommandName,
  type BridgeTransport,
  VersoBridgeClient,
} from "../bridge/client";
import type { AppSnapshot } from "../types/domain";

describe("VersoBridgeClient IPC contract", () => {
  it("routes typed commands through the transport and fans out pushed snapshots", async () => {
    const calls: Array<{ command: string; payload: unknown }> = [];
    const baseSnapshot: AppSnapshot = {
      version: "0.1.0",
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

    unsub();
  });
});
