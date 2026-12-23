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
}

/** Six hues, then the same ones deep. */
export const markColours: readonly Colour[] = [
  { ground: "oklch(0.5 0.125 255)", ink: "oklch(0.98 0.012 255)" },
  { ground: "oklch(0.5 0.12 48)", ink: "oklch(0.98 0.012 48)" },
  { ground: "oklch(0.5 0.088 180)", ink: "oklch(0.98 0.012 180)" },
  { ground: "oklch(0.5 0.15 295)", ink: "oklch(0.98 0.012 295)" },
  { ground: "oklch(0.5 0.11 116)", ink: "oklch(0.98 0.012 116)" },
  { ground: "oklch(0.5 0.14 320)", ink: "oklch(0.98 0.012 320)" },
  { ground: "oklch(0.35 0.094 255)", ink: "oklch(0.89 0.06 255)" },
  { ground: "oklch(0.35 0.09 48)", ink: "oklch(0.89 0.06 48)" },
  { ground: "oklch(0.35 0.066 180)", ink: "oklch(0.89 0.06 180)" },
  { ground: "oklch(0.35 0.113 295)", ink: "oklch(0.89 0.06 295)" },
  { ground: "oklch(0.35 0.083 116)", ink: "oklch(0.89 0.06 116)" },
  { ground: "oklch(0.35 0.105 320)", ink: "oklch(0.89 0.06 320)" },
];

/** A mark's colour; one of a later core, which has more of them, takes one of these. */
export const colourOf = (m: Mark): Colour => markColours[m.colour % markColours.length];

/** The Projects' marks by name; a core older than the marks gives none. */
export function marksOf(projects: readonly Project[]): ReadonlyMap<string, Mark> {
  return new Map(projects.flatMap((p) => (p.mark ? [[p.name, p.mark]] : [])));
}
