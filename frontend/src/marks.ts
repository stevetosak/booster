/**
 * The colours of the Projects' marks. The core gives a Project the place of
 * its colour here (internal/project/marks.go), and a Project keeps it: a
 * colour may change its value, never its place. They are no roles of a theme,
 * so a mark looks the same in every theme. Each ground is darker than any
 * state's colour, with a hue at least 25° from those of working and waiting in
 * booster's themes; the letters stand at 4.5:1 or more on it. A theme can give
 * the glass the hue of the Agent's mark (theme/apply.ts).
 */

import type { Mark, Project } from "./core";

interface Colour {
  ground: string;
  ink: string;
  /** Its hue as a light, which the island has while the Project is chosen in it. */
  light: string;
}

const colour = (ground: string, ink: string, hue: number): Colour => ({ ground: `oklch(${ground} ${hue})`, ink: `oklch(${ink} ${hue})`, light: `oklch(0.76 0.12 ${hue})` });

/** Six hues, then the same ones deep. */
export const markColours: readonly Colour[] = [
  colour("0.5 0.125", "0.98 0.012", 255),
  colour("0.5 0.12", "0.98 0.012", 48),
  colour("0.5 0.088", "0.98 0.012", 180),
  colour("0.5 0.15", "0.98 0.012", 295),
  colour("0.5 0.11", "0.98 0.012", 116),
  colour("0.5 0.14", "0.98 0.012", 320),
  colour("0.35 0.094", "0.89 0.06", 255),
  colour("0.35 0.09", "0.89 0.06", 48),
  colour("0.35 0.066", "0.89 0.06", 180),
  colour("0.35 0.113", "0.89 0.06", 295),
  colour("0.35 0.083", "0.89 0.06", 116),
  colour("0.35 0.105", "0.89 0.06", 320),
];

/** A mark's colour; one of a later core, which has more of them, takes one of these. */
export const colourOf = (m: Mark): Colour => markColours[m.colour % markColours.length];

/** The letters that a name gets first in the core (lettersOf in internal/project/marks.go): of its two first words, else its first two. */
export function lettersOf(name: string): string {
  const words = name.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? ["?"];
  const [first, second] = words.map((w) => [...w]);
  return second ? first[0] + second[0] : first.slice(0, 2).join("");
}

/** The Projects' marks by name; a core older than the marks gives none. */
export function marksOf(projects: readonly Project[]): ReadonlyMap<string, Mark> {
  return new Map(projects.flatMap((p) => (p.mark ? [[p.name, p.mark]] : [])));
}
