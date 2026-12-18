declare const __APP_VERSION__: string | undefined;

export const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.3.0";
export const RELEASES_PAGE_URL = "https://github.com/coredium98/Verso/releases";
const LATEST_RELEASE_API = "https://api.github.com/repos/coredium98/Verso/releases/latest";

export interface UpdateCheckResult {
  status: "up_to_date" | "update_available" | "error";
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string;
  releaseNotes?: string | null;
  publishedAt?: string | null;
  errorMessage?: string;
}

export function parseSemver(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^v/i, "").split("-")[0];
  const parts = cleaned.split(".");
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => Number.parseInt(p, 10));
  if (nums.some((n) => Number.isNaN(n) || n < 0)) return null;
  return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
}

/** Returns > 0 if `latest` is newer than `current`, 0 if equal, < 0 if older. */
export function compareSemver(current: string, latest: string): number {
  const c = parseSemver(current);
  const l = parseSemver(latest);
  if (!c || !l) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (l[i] !== c[i]) return l[i] - c[i];
  }
  return 0;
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
    const payload = (await response.json()) as {
      tag_name?: string;
      html_url?: string;
      body?: string;
      published_at?: string;
    };
    const latestTag = (payload.tag_name ?? "").replace(/^v/i, "").trim();
    if (!latestTag) {
      return {
        status: "up_to_date",
        currentVersion,
        latestVersion: currentVersion,
        releaseUrl: payload.html_url || RELEASES_PAGE_URL,
      };
    }
    const isNewer = compareSemver(currentVersion, latestTag) > 0;
    return {
      status: isNewer ? "update_available" : "up_to_date",
      currentVersion,
      latestVersion: latestTag,
      releaseUrl: payload.html_url || RELEASES_PAGE_URL,
      releaseNotes: payload.body ?? null,
      publishedAt: payload.published_at ?? null,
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
