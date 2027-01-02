import { useSyncExternalStore } from "react";
import { versoBridge } from "../bridge/client";
import type { InstalledPhotoAppDTO, PhotoAppListDTO } from "../types/domain";

// The settings, the menus and the large view show the same apps.
const listeners = new Set<() => void>();
let list: PhotoAppListDTO = { apps: [], editorID: null, newAppID: null };

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Reads which apps are on this computer. With `looksForNew`, gives the one that just came. */
export async function readPhotoApps(looksForNew = false): Promise<InstalledPhotoAppDTO | null> {
  list = await versoBridge.invoke("getPhotoApps", { looksForNew });
  listeners.forEach((tell) => tell());
  return list.apps.find((app) => app.id === list.newAppID) ?? null;
}

/** `null` means that photos are not edited in another app. */
export async function choosePhotoEditor(appID: string | null) {
  await versoBridge.invoke("choosePhotoEditor", { appID });
  await readPhotoApps();
}

export async function showPhotoApp(appID: string, isShown: boolean) {
  await versoBridge.invoke("showPhotoApp", { appID, isShown });
  await readPhotoApps();
}

export function usePhotoApps() {
  return useSyncExternalStore(subscribe, () => list);
}

/** The app that edits photos in one click, if there is one. */
export function usePhotoEditor(): InstalledPhotoAppDTO | undefined {
  const { apps, editorID } = usePhotoApps();
  return apps.find((app) => app.id === editorID);
}
