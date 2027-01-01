import { versoBridge } from "../bridge/client";

declare const __APP_VERSION__: string | undefined;

export const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.3.0";
export const RELEASES_PAGE_URL = "https://github.com/coredium98/Verso/releases";
const LATEST_RELEASE_API = "https://api.github.com/repos/coredium98/Verso/releases/latest";

export interface UpdateCheckResult {
  status: "up_to_date" | "update_available" | "error";
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string;
  errorMessage?: string;
}

export async function checkForVersoUpdate(
  currentVersion: string = APP_VERSION,
): Promise<UpdateCheckResult> {
  try {
    const response = await fetch(LATEST_RELEASE_API, {
      headers: {
        Accept: "application/vnd.github+json",
      },
    });
    if (response.status === 404) {
      // No GitHub release published yet; treat as up to date without noisy errors
      return {
        status: "up_to_date",
        currentVersion,
        latestVersion: currentVersion,
        releaseUrl: RELEASES_PAGE_URL,
      };
    }
    if (!response.ok) {
      return {
        status: "error",
        currentVersion,
        latestVersion: null,
        releaseUrl: RELEASES_PAGE_URL,
        errorMessage: `HTTP ${response.status}`,
      };
    }
    const release: unknown = await response.json();
    const newer = await versoBridge.invoke("readRelease", { current: currentVersion, release });
    return {
      status: newer ? "update_available" : "up_to_date",
      currentVersion,
      latestVersion: newer?.version ?? currentVersion,
      releaseUrl: newer?.url ?? RELEASES_PAGE_URL,
    };
  } catch (err: unknown) {
    return {
      status: "error",
      currentVersion,
      latestVersion: null,
      releaseUrl: RELEASES_PAGE_URL,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}
