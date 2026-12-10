/**
 * The theme's colours for the editor. tokens.css gives them in OKLCH, and a
 * VS Code theme takes "#rrggbb" or "#rrggbbaa", so this converts them (the
 * matrices of Björn Ottosson's Oklab, into sRGB, clipped to its gamut).
 */

/** "#rrggbb" of an OKLCH colour; with alpha below 1, "#rrggbbaa". */
export function oklchToHex(l: number, c: number, hue: number, alpha = 1): string {
  const h = (hue * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  const channels = linear.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(x, 0) ** (1 / 2.4) - 0.055));
  if (alpha < 1) channels.push(alpha);
  return "#" + channels.map((x) => Math.round(Math.min(Math.max(x, 0), 1) * 255).toString(16).padStart(2, "0")).join("");
}

/**
 * A colour as CSS gives it to the editor's theme: "oklch(L C H)" or
 * "oklch(L C H / A)" with L as a number or a percentage, "#hex" as it is,
 * "rgb(R, G, B)" or "rgba(R, G, B, A)" as a canvas gives it back, or
 * one of those mixed with transparent in oklab, which is the colour with less
 * alpha. Anything else is not a colour the theme can take, and gives "".
 */
export function cssToHex(css: string): string {
  const text = css.trim();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(text)) return text.toLowerCase();
  const mix = /^color-mix\(\s*in\s+oklab\s*,\s*(.+?)\s+([\d.]+)%\s*,\s*transparent\s*\)$/i.exec(text);
  if (mix) {
    const hex = cssToHex(mix[1]);
    if (!hex) return "";
    const alpha = (hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1) * (Number(mix[2]) / 100);
    return hex.slice(0, 7) + Math.round(alpha * 255).toString(16).padStart(2, "0");
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(text);
  if (rgb) {
    const hex = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
    const alpha = rgb[4] === undefined ? "" : hex(Number(rgb[4]) * 255);
    return `#${hex(Number(rgb[1]))}${hex(Number(rgb[2]))}${hex(Number(rgb[3]))}${alpha === "ff" ? "" : alpha}`;
  }
  const m = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/i.exec(text);
  if (!m) return "";
  const l = Number(m[1]) / (m[2] ? 100 : 1);
  const alpha = m[5] === undefined ? 1 : Number(m[5]) / (m[6] ? 100 : 1);
  return oklchToHex(l, Number(m[3]), Number(m[4]), alpha);
}
