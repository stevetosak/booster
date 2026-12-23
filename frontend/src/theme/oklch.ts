/** Colours in the oklch() form of a theme's file and of the marks. No DOM. */

interface Oklch {
  lightness: number;
  chroma: number;
  hue: number;
  /** As the form has it: "0.64", or "" for none. */
  alpha: string;
}

function parts(css: string): Oklch | null {
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)\s*)?\)$/.exec(css);
  return m && { lightness: Number(m[1]), chroma: Number(m[2]), hue: Number(m[3]), alpha: m[4] ?? "" };
}

/** The hue of a colour in degrees; null for one in another form. */
export function hueOf(css: string): number | null {
  return parts(css)?.hue ?? null;
}

/** The colour with its hue turned by some degrees; one in another form stays as it is. */
export function turned(css: string, by: number): string {
  const c = parts(css);
  if (!c) return css;
  const hue = (((c.hue + by) % 360) + 360) % 360;
  return `oklch(${c.lightness} ${c.chroma} ${Number(hue.toFixed(2))}${c.alpha && ` / ${c.alpha}`})`;
}
