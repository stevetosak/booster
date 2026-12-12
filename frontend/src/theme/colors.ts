/**
 * The theme's colours for what cannot read oklch: xterm.js parses only hex
 * and rgb. A canvas paints the token's value into one pixel and reads it back
 * in sRGB; an engine that cannot paint the value keeps the fallback.
 */

let pixel: CanvasRenderingContext2D | null | undefined;

export function tokenColor(token: string, fallback: string, alpha = 1): string {
  return cssColor(getComputedStyle(document.documentElement).getPropertyValue(token).trim(), fallback, alpha);
}

/** A CSS colour, such as a theme's oklch(), as rgb() or rgba(). */
export function cssColor(value: string, fallback: string, alpha = 1): string {
  pixel ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!pixel) return fallback;
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = fallback;
  if (value) pixel.fillStyle = value; // a value the canvas cannot read leaves the fallback
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
  return alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : `rgb(${r}, ${g}, ${b})`;
}
