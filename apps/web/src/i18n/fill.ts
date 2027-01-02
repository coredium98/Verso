/** A count as the language of the page writes it: « 12 345 » or "12,345". */
export function grouped(count: number): string {
  return count.toLocaleString(document.documentElement.lang || "fr");
}

/** These numbers are names: nobody writes the year 1,985. */
const NAMES = new Set(["year", "first", "last", "number"]);

/**
 * Puts values in a text of the catalog: `{name}` is a value, `{count:photo|photos}` is the word for
 * that number, and `#` is the number in such a word.
 */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)(?::([^{}]*))?\}/g, (place, name: string, words?: string) => {
    if (!(name in values)) return place;
    const value = values[name];
    const written = typeof value === "number" && !NAMES.has(name) ? grouped(value) : String(value);
    if (words === undefined) return written;
    const number = Number(values[name]);
    const [one, many, none = many] = words.split("|");
    return (number === 1 ? one : number === 0 ? none : many).replace("#", written);
  });
}

/** In French, zero is singular: « 0 photo ». */
export function withSingularZero<Catalog extends object>(catalog: Catalog): Catalog {
  const entries = Object.entries(catalog).map(([key, text]: [string, string]) => [
    key,
    text.replace(/\{(\w+):([^{}|]*)\|([^{}|]*)\}/g, "{$1:$2|$3|$2}"),
  ]);
  return Object.fromEntries(entries) as Catalog;
}

/** In French, a sign such as « : » stays on the line of its word. */
export function withFrenchSpaces<Catalog extends object>(catalog: Catalog): Catalog {
  const entries = Object.entries(catalog).map(([key, text]: [string, string]) => [
    key,
    text.replace(/ (?=[:?!;»])/g, "\u00a0").replace(/« /g, "«\u00a0"),
  ]);
  return Object.fromEntries(entries) as Catalog;
}
