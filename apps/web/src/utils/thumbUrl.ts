/**
 * DPR-aware, platform-adaptive thumbnail URL builder.
 * - Multiplies CSS pixel dimensions by `devicePixelRatio` (capped at 2x) for crisp Retina / 4K rendering.
 * - Appends `&mtime=` when available so WebKit + disk cache serve `Cache-Control: immutable` hits at 0 ms.
 * - Uses `http://verso.localhost/thumb` on Windows WebView2 (Tauri 2 custom scheme mapping) vs `verso://thumb` on macOS WebKit.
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
  const params = new URLSearchParams();
  params.set("path", filePath);
  params.set("size", String(physicalSize));
  if (options?.mtime && options.mtime > 0) {
    params.set("mtime", String(options.mtime));
  }
  if (options?.crop) {
    params.set("crop", options.crop);
  }
  return `${base}?${params.toString()}`;
}
