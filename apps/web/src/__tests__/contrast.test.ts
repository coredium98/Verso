/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";

type Color = { r: number; g: number; b: number; a: number };
type Variables = Map<string, string>;

const STYLES = import.meta.glob<string>("../styles/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});
/** The accent colours that macOS offers, light and dark. */
const MAC_ACCENTS = [
  "#007aff",
  "#0a84ff",
  "#af52de",
  "#bf5af2",
  "#ff2d55",
  "#ff375f",
  "#ff3b30",
  "#ff453a",
  "#ff9500",
  "#ff9f0a",
  "#ffcc00",
  "#ffd60a",
  "#28cd41",
  "#32d74b",
  "#8e8e93",
  "#98989d",
];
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

function variablesOf(isLight: boolean, attributes: string[], accent?: string): Variables {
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
  if (accent) variables.set("--color-accent-system", accent);
  return variables;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toScreen = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** A colour with another lightness and less colour, as `oklch(from …)` gives it. */
function relativeOklch(color: Color, lightness: string, chroma: string): Color {
  const [r, g, b] = [color.r, color.g, color.b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const fullA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const fullB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(fullA, fullB);
  const L = limit(0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, lightness);
  const ratio = c === 0 ? 0 : limit(c, chroma) / c;
  const [A, B] = [fullA * ratio, fullB * ratio];
  const l3 = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m3 = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s3 = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const [red, green, blue] = [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ].map((v) => toScreen(Math.min(1, Math.max(0, v))));
  return { r: red, g: green, b: blue, a: color.a };
}

/** Applies `min(l, 0.5)`, `max(l, 0.8)` or a plain letter to a value. */
function limit(value: number, rule: string): number {
  const found = /^(min|max)\(\w, ([\d.]+)\)$/.exec(rule);
  if (!found) return value;
  return found[1] === "min" ? Math.min(value, Number(found[2])) : Math.max(value, Number(found[2]));
}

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
  const oklch = /^oklch\(from (var\([^)]+\)) (.+\)|l) (min\(.+?\)|c) h\)$/.exec(value);
  if (oklch) return relativeOklch(colorOf(oklch[1], variables), oklch[2], oklch[3]);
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
    [false, true].map((isHigh) => ({ isLight, isHigh })),
  );

  it.each(themes)("stays readable on Windows (light: $isLight, high: $isHigh)", (theme) => {
    const attributes = [':root[data-platform="windows"]'];
    if (theme.isHigh) attributes.push(':root[data-contrast="high"]');
    expect(weakPairs(variablesOf(theme.isLight, attributes))).toEqual([]);
  });

  it.each(themes)("stays readable on a Mac (light: $isLight, high: $isHigh)", (theme) => {
    const attributes = [':root[data-platform="macos"]'];
    if (theme.isHigh) attributes.push(':root[data-contrast="high"]');
    for (const accent of MAC_ACCENTS) {
      const weak = weakPairs(variablesOf(theme.isLight, attributes, accent));
      expect(weak, `with the accent ${accent}`).toEqual([]);
    }
  });

  it("measures a known pair", () => {
    const [black, white] = ["#000000", "#ffffff"].map((value) => colorOf(value, new Map()));
    expect(contrast(black, white)).toBeCloseTo(21, 1);
  });
});

describe("Animations of the styles", () => {
  // A hidden window stops its animations: a colour caught in the middle of one stays wrong until
  // the window is drawn again, for example after macOS turned dark.
  it("never animate a colour", () => {
    const animated = Object.entries(STYLES).flatMap(([file, css]) => {
      return [...css.matchAll(/transition(?:-property)?:\s*([^;]+);/g)]
        .filter(([, value]) => /color|background|border|shadow|fill|stroke|\ball\b/.test(value))
        .map(([rule]) => `${file}: ${rule}`);
    });
    expect(animated).toEqual([]);
  });
});
