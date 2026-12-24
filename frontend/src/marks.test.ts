/// <reference types="vite/client" />
import { describe, expect, test } from "vitest";
import { cssToHex } from "./editor/color";
import { colourOf, lettersOf, markColours, marksOf } from "./marks";
import { project } from "./fixtures";

/** The themes that ship, as their files name their colours. */
const presets = Object.entries(import.meta.glob<{ colors?: Record<string, string> }>("../../internal/theme/presets/*.json", { import: "default", eager: true }));

/** WCAG's contrast of two colours. */
function contrast(a: string, b: string): number {
  const light = (css: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(cssToHex(css).slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
const partsOf = (css: string) => /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(css)!.slice(1).map(Number);

describe("the colours of the marks", () => {
  test("the letters stand at 4.5:1 or more on each ground", () => {
    for (const { ground, ink } of markColours) expect(contrast(ground, ink), ground).toBeGreaterThanOrEqual(4.5);
  });

  test("no two grounds are the same", () => expect(new Set(markColours.map((c) => cssToHex(c.ground))).size).toBe(markColours.length));

  test("each ground is darker than the colours of the states, with another hue, in every preset", () => {
    expect(presets).toHaveLength(6);
    for (const [file, { colors = {} }] of presets) {
      for (const role of ["working", "waiting"].filter((r) => r in colors)) {
        const [light, , hue] = partsOf(colors[role]);
        for (const { ground } of markColours) {
          const [l, , h] = partsOf(ground);
          const apart = Math.abs(((h - hue + 540) % 360) - 180);
          expect(apart, `${ground} and ${role} of ${file}`).toBeGreaterThanOrEqual(25);
          expect(light - l, `${ground} and ${role} of ${file}`).toBeGreaterThanOrEqual(0.2);
        }
      }
    }
  });
});

test("a colour that the page does not know yet takes one that it has", () => {
  expect(colourOf({ letters: "ab", colour: markColours.length })).toBe(markColours[0]);
});

test("the marks by the Projects' names, without those that have none", () => {
  const mark = { letters: "ap", colour: 3 };
  expect([...marksOf([{ ...project("app"), mark }, project("lib")])]).toEqual([["app", mark]]);
});

test("a name has the letters that the core gives it first (TestLettersOfAName)", () => {
  expect(["harbor", "sky-atlas", "skyAtlas", "HTTP", "shop.example", "Čamec", "2048", "--"].map(lettersOf)).toEqual(["ha", "sa", "sa", "ht", "se", "ča", "20", "?"]);
});
