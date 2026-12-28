/** The text without its accents. */
export function removeAccents(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** The text as searches compare it: "Été " and "ete" are the same. */
export function foldText(text: string): string {
  return removeAccents(text).toLowerCase().trim();
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function stripExtension(filename: string): string {
  return filename.replace(/\.[^.]+$/, "");
}
