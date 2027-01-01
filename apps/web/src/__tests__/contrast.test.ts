/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";

type Color = { r: number; g: number; b: number; a: number };
type Variables = Map<string, string>;

const STYLES = import.meta.glob<string>("../styles/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});
/** The least contrast of a text, from the Web Content Accessibility Guidelines, level AA. */
const LEAST = 4.5;

/** The blocks of `tokens.css` as `[is light only, selector, declarations]`, in their order. */
function readBlocks(): [boolean, string, string][] {
  const css = STYLES["../styles/tokens.css"].replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks: [boolean, string, string][] = [];
  const light = /@media \(prefers-color-scheme: light\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
  let end = 0;
  const add = (part: string, isLight: boolean) => {
    for (const [, selector, body] of part.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      blocks.push([isLight, selector.trim(), body]);
    }
  };
  for (const found of css.matchAll(light)) {
    add(css.slice(end, found.index), false);
    add(found[1], true);
    end = found.index + found[0].length;
  }
  add(css.slice(end), false);
  return blocks;
}

function variablesOf(isLight: boolean, attributes: string[]): Variables {
  const variables: Variables = new Map();
  // A selector with an attribute wins over `:root` alone, even when it is written earlier.
  const blocks = readBlocks().filter(([onlyLight]) => isLight || !onlyLight);
  const plain = blocks.filter(([, selector]) => selector === ":root");
  const chosen = blocks.filter(([, selector]) => attributes.includes(selector));
  for (const [, , body] of [...plain, ...chosen]) {
    for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
      variables.set(name, value.replace(/\s+/g, " ").trim());
    }
  }
  return variables;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

function colorOf(value: string, variables: Variables): Color {
  const variable = /^var\((--[\w-]+)(?:, ([^)]+))?\)$/.exec(value);
  if (variable) {
    const next = variables.get(variable[1]) ?? variable[2];
    if (!next) throw new Error(`Unknown colour ${value}`);
    return colorOf(next, variables);
  }
  const hex = /^#([\da-f]{6})$/i.exec(value);
  if (hex) {
    const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16) / 255);
    return { r, g, b, a: 1 };
  }
  const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(value);
  if (rgba) {
    const [r, g, b] = rgba.slice(1, 4).map((part) => Number(part) / 255);
    return { r, g, b, a: Number(rgba[4]) };
  }
  const mix = /^color-mix\(in srgb, (.+) (\d+)%, transparent\)$/.exec(value);
  if (mix) {
    const color = colorOf(mix[1], variables);
    return { ...color, a: color.a * (Number(mix[2]) / 100) };
  }
  throw new Error(`This test cannot read the colour ${value}`);
}

function over(front: Color, back: Color): Color {
  const blend = (f: number, b: number) => f * front.a + b * (1 - front.a);
  return { r: blend(front.r, back.r), g: blend(front.g, back.g), b: blend(front.b, back.b), a: 1 };
}

function contrast(first: Color, second: Color): number {
  const light = ({ r, g, b }: Color) =>
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  const [low, high] = [light(first), light(second)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const BACKGROUNDS = ["canvas", "elevated", "tray", "control", "input", "popover"];
const TEXTS = ["text-primary", "text-secondary", "text-tertiary", "accent-text"];
/** White or light text on a coloured background. */
const FILLS = [
  ["text-on-accent", "accent"],
  ["text-on-accent", "accent-hover"],
  ["text-on-accent", "destructive-fill"],
];

/** The colours that the person can choose, as the styles know them. */
const ACCENTS = [
  ...new Set(
    readBlocks().flatMap(
      ([, selector]) => /^\[data-accent="(\w+)"\]$/.exec(selector)?.slice(1) ?? [],
    ),
  ),
];

function weakPairs(variables: Variables): string[] {
  const color = (name: string) => colorOf(`var(--color-${name})`, variables);
  const weak: string[] = [];
  const check = (text: string, name: string, background: Color) => {
    const value = contrast(over(color(text), background), background);
    if (value < LEAST) weak.push(`${text} on ${name}: ${value.toFixed(2)}`);
  };
  const canvas = color("bg-canvas");
  for (const name of BACKGROUNDS) {
    const background = over(color(`bg-${name}`), canvas);
    for (const text of TEXTS) {
      check(text, name, background);
      check(text, `${name} with the tint`, over(color("accent-tint"), background));
    }
    for (const text of ["accent-destructive", "accent-warning", "accent-success"]) {
      check(text, name, background);
    }
    check(
      "accent-success",
      `${name} with the success tint`,
      over(color("accent-success-tint"), background),
    );
  }
  for (const [text, fill] of FILLS) check(text, fill, color(fill));
  return weak;
}

describe("Contrast of the colours", () => {
  const themes = [false, true].flatMap((isLight) =>
    [false, true].flatMap((isHigh) => ACCENTS.map((accent) => ({ isLight, isHigh, accent }))),
  );

  it("knows every colour of the settings", () => {
    expect(ACCENTS).toHaveLength(8);
  });

  it.each(themes)(
    "stays readable in $accent (light: $isLight, high: $isHigh)",
    ({ isLight, isHigh, accent }) => {
      const attributes = [`[data-accent="${accent}"]`];
      if (isHigh) attributes.push(':root[data-contrast="high"]');
      expect(weakPairs(variablesOf(isLight, attributes))).toEqual([]);
    },
  );

  it("measures a known pair", () => {
    const [black, white] = ["#000000", "#ffffff"].map((value) => colorOf(value, new Map()));
    expect(contrast(black, white)).toBeCloseTo(21, 1);
  });
});

describe("Animations of the styles", () => {
  // A hidden window stops its animations: a colour caught in the middle of one stays wrong until
  // the window is drawn again, for example after Windows turned dark.
  it("never animate a colour", () => {
    const animated = Object.entries(STYLES).flatMap(([file, css]) => {
      return [...css.matchAll(/transition(?:-property)?:\s*([^;]+);/g)]
        .filter(([, value]) => /color|background|border|shadow|fill|stroke|\ball\b/.test(value))
        .map(([rule]) => `${file}: ${rule}`);
    });
    expect(animated).toEqual([]);
  });
});
