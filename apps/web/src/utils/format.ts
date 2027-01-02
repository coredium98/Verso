import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { UILanguage } from "../types/domain";

const KILOBYTE = 1024;
const MEGABYTE = KILOBYTE * 1024;
const GIGABYTE = MEGABYTE * 1024;

const formatters = new Map<string, Intl.NumberFormat>();

/** A number as the language writes it: "3.5" or "3,5". */
export function formatNumber(value: number, language: UILanguage, decimals = 0): string {
  const key = `${language}:${decimals}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(language, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatters.set(key, formatter);
  }
  return formatter.format(value);
}

/** "33%" or "33 %". */
export function formatPercent(percent: number, language: UILanguage): string {
  return (percent / 100).toLocaleString(language, { style: "percent" });
}

/** The size of a file. A file that is not empty has at least 1 KB. */
export function formatBytes(bytes: number, language: UILanguage): string {
  const t = getCatalog(language);
  const size = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  if (size >= GIGABYTE) {
    return fill(t.sizeGigabytes, { size: formatNumber(size / GIGABYTE, language, 1) });
  }
  if (size >= MEGABYTE) {
    return fill(t.sizeMegabytes, { size: formatNumber(size / MEGABYTE, language, 1) });
  }
  return fill(t.sizeKilobytes, { size: formatNumber(Math.ceil(size / KILOBYTE), language) });
}
