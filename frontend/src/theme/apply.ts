/**
 * A theme on the page: its colours as the tokens of tokens.css, which every
 * style reads, so the window changes with no other code. tokens.css holds
 * Deep water, which the page shows before the core sends the themes.
 */

import type { Theme } from "../core";
import { turned } from "./oklch";

/** The theme every chain ends at, and the one in use when the settings name an unknown theme. */
export const baseTheme = "deep-water";

/**
 * A theme's tokens: --color-<role> for the well, --glass-<role> for what lies
 * on the glass and --syn-<name> for the code. hue is the colour of the Agent
 * on the screen, which some themes give to the glass; null for none.
 */
export function themeTokens(theme: Theme, hue: number | null = null): [string, string][] {
  const named = (prefix: string, colours: Record<string, string>) => Object.entries(colours).map(([name, value]): [string, string] => [`--${prefix}-${name}`, value]);
  const agent = hue === null ? {} : Object.fromEntries(Object.entries(theme.agent ?? {}).map(([role, value]) => [role, turned(value, hue)]));
  return [...named("color", theme.colors), ...named("glass", { ...theme.glass, ...agent }), ...named("syn", theme.syntax)];
}

/** What the window needs of a theme for its glass. */
export interface GlassTone {
  light: boolean;
  /** The glass' own colour, as CSS; its alpha is its strength. */
  tint: string;
}

/** The tone of a theme's glass, with the colour of the Agent on the screen; before the first theme that of tokens.css. */
export function glassTone(theme: Theme | null, hue: number | null = null): GlassTone {
  const tint = theme ? Object.fromEntries(themeTokens(theme, hue))["--glass-tint"] : getComputedStyle(document.documentElement).getPropertyValue("--glass-tint");
  return { light: theme?.ground === "light", tint };
}

/** The theme the settings name; Deep water when it is no theme or one with a fault; null before the core sent any. */
export function chosenTheme(themes: readonly Theme[], id: string): Theme | null {
  return themes.find((t) => t.id === id) ?? themes.find((t) => t.id === baseTheme) ?? null;
}

const applied = new WeakMap<HTMLElement, string[]>();

/** Puts a theme's tokens on root in place of the last theme's; null leaves tokens.css's. */
export function applyTheme(root: HTMLElement, theme: Theme | null, hue: number | null = null): void {
  const tokens = theme ? themeTokens(theme, hue) : [];
  const names = new Set(tokens.map(([name]) => name));
  for (const name of applied.get(root) ?? []) if (!names.has(name)) root.style.removeProperty(name);
  for (const [name, value] of tokens) root.style.setProperty(name, value);
  root.dataset.ground = theme?.ground ?? "dark";
  applied.set(root, [...names]);
}
