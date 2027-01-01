import type { PortraitDTO } from "../types/domain";

/**
 * DPR-aware, platform-adaptive thumbnail URL builder using strict RFC 3986 percent-encoding.
 *
 * IMPORTANT: Do NOT use `URLSearchParams.toString()` here, because `application/x-www-form-urlencoded`
 * serializes spaces as `+`, whereas Apple's `URLComponents` (RFC 3986) treats `+` as a literal plus sign,
 * breaking every folder or filename that contains spaces. `encodeURIComponent` encodes spaces as `%20`
 * and literal `+` characters as `%2B`.
 */
export function buildThumbUrl(
  filePath: string,
  cssPixelSize = 180,
  options?: {
    mtime?: number | null;
    crop?: string | null;
    dprOverride?: number;
  },
): string {
  const dprRaw =
    options?.dprOverride ??
    (typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio)
      ? window.devicePixelRatio
      : 1);
  const dpr = Math.min(Math.max(dprRaw, 1), 2);
  const physicalSize = Math.round(cssPixelSize * dpr);

  const isWindowsTauri =
    typeof window !== "undefined" &&
    Boolean(window.__TAURI_INTERNALS__) &&
    typeof navigator !== "undefined" &&
    /Win/i.test(navigator.userAgent);

  const base = isWindowsTauri ? "http://verso.localhost/thumb" : "verso://thumb";
  const queryParts = [
    `path=${encodeURIComponent(filePath)}`,
    `size=${encodeURIComponent(String(physicalSize))}`,
  ];
  if (options?.mtime && options.mtime > 0) {
    queryParts.push(`mtime=${encodeURIComponent(String(options.mtime))}`);
  }
  if (options?.crop) {
    queryParts.push(`crop=${encodeURIComponent(options.crop)}`);
  }
  return `${base}?${queryParts.join("&")}`;
}

/** Only the face, cut out of its photo. */
export function faceThumbUrl(
  photo: { filePath: string; modifiedAtUnixMs?: number },
  face: { x: number; y: number; width: number; height: number },
  cssPixelSize: number,
): string {
  const crop = [face.x, face.y, face.width, face.height].map((side) => side.toFixed(4)).join(",");
  return buildThumbUrl(photo.filePath, cssPixelSize, { mtime: photo.modifiedAtUnixMs, crop });
}

/** The face of a person, or the whole photo when there is no face to show. */
export function portraitUrl(
  { filePath, faceRegion }: PortraitDTO,
  cssPixelSize: number,
  photo?: { modifiedAtUnixMs?: number },
): string {
  const mtime = photo?.modifiedAtUnixMs;
  return faceRegion
    ? faceThumbUrl({ filePath, modifiedAtUnixMs: mtime }, faceRegion, cssPixelSize)
    : buildThumbUrl(filePath, cssPixelSize, { mtime });
}
